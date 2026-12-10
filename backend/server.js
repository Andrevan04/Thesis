const express = require('express')
const cors = require('cors')
const helmet = require('helmet')
const { rateLimit } = require('express-rate-limit')
const dotenv = require('dotenv')
const fs = require('node:fs')
const path = require('node:path')
const { Pool } = require('pg')
const {
  createRoadGraph,
  shortestPath,
  recommendAssignments,
  recommendReplacement,
  routeProposalMatchesCurrentPath,
} = require('./optimization')
const { createToken, hashPassword, hashToken, verifyPassword, hasStaffAccess } = require('./auth')
const { getFrontendOrigins, validateRuntimeConfig } = require('./runtimeConfig')
const axios = require("axios");

dotenv.config({ path: ['.env.local', '.env'] })

const app = express()
const PORT = Number(process.env.PORT) || 5000
const HOST = process.env.HOST || '127.0.0.1'
const hasDatabaseConfig = Boolean(process.env.DATABASE_URL || process.env.DB_HOST)
const configuredSslMode = process.env.PGSSLMODE
if (configuredSslMode && !['require', 'verify-ca', 'verify-full'].includes(configuredSslMode)) {
  throw new Error('PGSSLMODE must be require, verify-ca, or verify-full.')
}
const databaseUrlHasTls = (() => {
  if (!process.env.DATABASE_URL) return false
  try {
    return ['require', 'verify-ca', 'verify-full'].includes(new URL(process.env.DATABASE_URL).searchParams.get('sslmode'))
  } catch {
    return false
  }
})()
const hasDatabaseTlsConfig = Boolean(
  process.env.PGSSLROOTCERT
  || process.env.DB_SSL_CA
  || databaseUrlHasTls
  || ['require', 'verify-ca', 'verify-full'].includes(configuredSslMode),
)
const frontendOrigins = getFrontendOrigins({
  frontendOrigin: process.env.FRONTEND_ORIGIN,
  externalUrl: process.env.RENDER_EXTERNAL_URL,
  nodeEnv: process.env.NODE_ENV,
})
validateRuntimeConfig({
  nodeEnv: process.env.NODE_ENV,
  hasDatabaseConfig,
  hasDatabaseTlsConfig,
  frontendOrigins,
})
const poolOptions = {}

if (process.env.DATABASE_URL) {
  const databaseUrl = new URL(process.env.DATABASE_URL)
  if (configuredSslMode) {
    databaseUrl.searchParams.set('sslmode', configuredSslMode)
  }
  poolOptions.connectionString = databaseUrl.toString()
  if (process.env.PGSSLROOTCERT) {
    databaseUrl.searchParams.delete('sslmode')
    poolOptions.connectionString = databaseUrl.toString()
    poolOptions.ssl = {
      ca: fs.readFileSync(path.resolve(process.env.PGSSLROOTCERT), 'utf8'),
      rejectUnauthorized: true,
    }
  }
} else if (process.env.DB_HOST) {
  poolOptions.user = process.env.DB_USER
  poolOptions.password = process.env.DB_PASSWORD
  poolOptions.host = process.env.DB_HOST
  poolOptions.port = Number(process.env.DB_PORT || 5432)
  poolOptions.database = process.env.DB_NAME

  if (process.env.DB_SSL_CA) {
    poolOptions.ssl = {
      rejectUnauthorized: true,
      ca: fs.readFileSync(path.resolve(process.env.DB_SSL_CA), 'utf8'),
    }
  }
}

const pool = new Pool(poolOptions)

if (process.env.TRUST_PROXY_HOPS !== undefined) {
  const trustedProxyHops = Number(process.env.TRUST_PROXY_HOPS)
  if (!Number.isInteger(trustedProxyHops) || trustedProxyHops < 0) {
    throw new Error('TRUST_PROXY_HOPS must be a non-negative integer.')
  }
  app.set('trust proxy', trustedProxyHops)
}

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      baseUri: ["'self'"],
      connectSrc: [
        "'self'",
        'https://nominatim.openstreetmap.org',
        'https://geocode.arcgis.com',
        'https://router.project-osrm.org',
      ],
      fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
      imgSrc: ["'self'", 'data:', 'blob:', 'https://*.tile.openstreetmap.org'],
      objectSrc: ["'none'"],
      scriptSrc: ["'self'"],
      scriptSrcAttr: ["'none'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
    },
  },
}))
app.use(cors({
  origin: (origin, callback) => callback(null, !origin || frontendOrigins.includes(origin)),
  credentials: true,
}))

const createRateLimiter = (windowMs, limit, message) => rateLimit({
  windowMs,
  limit,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message },
})
const loginRateLimit = createRateLimiter(
  15 * 60 * 1000,
  10,
  'Too many sign-in attempts. Wait 15 minutes before trying again.',
)
const reportRateLimit = createRateLimiter(
  15 * 60 * 1000,
  10,
  'Too many report requests. Wait 15 minutes before trying again.',
)
const reportLookupRateLimit = createRateLimiter(
  15 * 60 * 1000,
  30,
  'Too many tracking-code lookups. Wait 15 minutes before trying again.',
)
const apiRateLimiters = new Map([
  ['/api/auth/login', loginRateLimit],
  ['/api/public/reports', reportRateLimit],
  ['/api/public/reports/lookup', reportLookupRateLimit],
])
app.use((req, res, next) => {
  if (req.method !== 'POST') return next()
  const limiter = apiRateLimiters.get(req.path)
  return limiter ? limiter(req, res, next) : next()
})
app.use(express.json({ limit: '6mb' }))

const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next)
const positiveId = (value) => /^\d+$/.test(String(value)) && Number(value) > 0
const staffRoles = ['Barangay personnel', 'Coordinator', 'Dispatcher', 'Administrator', 'Super Administrator']
const accountAssignableRoles = staffRoles.filter((role) => role !== 'Super Administrator')
const sessionCookieName = 'cdrrmo_staff_session'
const sessionDurationSeconds = 8 * 60 * 60
const isSecureCookie = process.env.COOKIE_SECURE === 'true' || process.env.NODE_ENV === 'production'
const cookieValue = (req, name) => {
  const cookie = req.headers.cookie?.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${name}=`))
  return cookie ? cookie.slice(name.length + 1) : null
}
const setSessionCookie = (res, token, maxAge = sessionDurationSeconds) => {
  const secure = isSecureCookie ? '; Secure' : ''
  res.setHeader(
    'Set-Cookie',
    `${sessionCookieName}=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/api; Max-Age=${maxAge}${secure}`,
  )
}
const publicStaffUser = (user) => ({
  user_id: user.user_id,
  full_name: user.full_name,
  username: user.username,
  role: user.role,
  unit_id: user.unit_id,
})
const requireStaff = (...roles) => async (req, res, next) => {
  try {
    const token = cookieValue(req, sessionCookieName)
    if (!token) return res.status(401).json({ message: 'Staff sign-in is required.' })

    const { rows } = await pool.query(`
      SELECT s.session_id, u.user_id, u.full_name, u.username, u.role, u.unit_id
      FROM auth_session s
      JOIN users u ON u.user_id = s.user_id
      WHERE s.token_hash = $1 AND s.expires_at > NOW() AND u.is_active = TRUE
    `, [hashToken(token)])

    if (!rows.length) {
      setSessionCookie(res, '', 0)
      return res.status(401).json({ message: 'Staff session expired. Sign in again.' })
    }

    if (!hasStaffAccess(rows[0].role, roles)) {
      return res.status(403).json({ message: 'Your staff role cannot perform this action.' })
    }

    req.staffUser = rows[0]
    await pool.query('UPDATE auth_session SET last_seen_at = NOW() WHERE session_id = $1', [rows[0].session_id])
    return next()
  } catch (error) {
    return next(error)
  }
}
const requireDatabase = asyncRoute(async (_req, res, next) => {
  if (!hasDatabaseConfig) {
    return res.status(503).json({ message: 'Database configuration is not available for this backend instance.' })
  }

  try {
    await pool.query('SELECT 1')
    next()
  } catch (error) {
    next(error)
  }
})

const tableList = (table, columns, orderBy) => asyncRoute(async (_req, res) => {
  const { rows } = await pool.query(`SELECT ${columns} FROM ${table} ORDER BY ${orderBy}`)
  res.json(rows)
})

const createLog = async (client, userId, action) => {
  await client.query(
    'INSERT INTO system_log (user_id, action_type) VALUES ($1, $2)',
    [userId, action],
  )
}

const roadEdgeStatusSql = `
  SELECT e.edge_id, e.from_node_id, e.to_node_id,
    effective.is_passable, e.distance_km, e.geometry_geojson,
    COALESCE(to_jsonb(e)->>'name', to_jsonb(e)->>'road_name') AS name,
    effective.last_verified_at, effective.expires_at,
    COALESCE(effective.verified_report_count, 0) AS verified_report_count,
    COALESCE(effective.has_conflict, FALSE) AS has_conflict
  FROM road_edge e
  LEFT JOIN LATERAL (
    SELECT
      CASE WHEN COUNT(DISTINCT r.is_passable) FILTER (WHERE r.expires_at > NOW()) = 1
        THEN BOOL_AND(r.is_passable) FILTER (WHERE r.expires_at > NOW()) ELSE NULL END AS is_passable,
      MAX(r.verified_at) AS last_verified_at,
      MAX(r.expires_at) AS expires_at,
      COUNT(*) FILTER (WHERE r.expires_at > NOW())::INTEGER AS verified_report_count,
      COUNT(DISTINCT r.is_passable) FILTER (WHERE r.expires_at > NOW()) > 1 AS has_conflict
    FROM road_report r
    WHERE r.edge_id = e.edge_id
      AND r.verification_status = 'Verified'
  ) effective ON TRUE
`

const loadRoadNetwork = async (database) => {
  const [nodeResult, edgeResult] = await Promise.all([
    database.query(`
      SELECT node_id, COALESCE(to_jsonb(n)->>'name', to_jsonb(n)->>'road_name',
        to_jsonb(n)->>'street_name', 'Road node ' || n.node_id) AS name,
        latitude, longitude
      FROM road_node n
    `),
    database.query(roadEdgeStatusSql),
  ]);

  return {
    nodes: nodeResult.rows,
    edges: edgeResult.rows,
    graph: createRoadGraph(nodeResult.rows, edgeResult.rows),
  };
};




app.get('/api/health', asyncRoute(async (_req, res) => {
  if (!hasDatabaseConfig) {
    return res.json({ status: 'ok', database: 'not-configured' })
  }

  await pool.query('SELECT 1')
  res.json({ status: 'ok', database: 'postgresql' })
}))

app.post('/api/auth/login', requireDatabase, asyncRoute(async (req, res) => {
  const username = typeof req.body.username === 'string' ? req.body.username.trim().toLowerCase() : ''
  const password = typeof req.body.password === 'string' ? req.body.password : ''
  if (!/^[a-z0-9._-]{3,64}$/.test(username) || password.length < 1 || password.length > 1024) {
    return res.status(400).json({ message: 'Enter your staff username and password.' })
  }

  const { rows } = await pool.query(
    `SELECT user_id, full_name, username, password_hash, role, unit_id,
      failed_login_attempts, locked_until, is_active
     FROM users WHERE LOWER(username) = $1`,
    [username],
  )
  const user = rows[0]
  if (!user || !user.is_active || !user.password_hash) {
    return res.status(401).json({ message: 'Username or password is incorrect.' })
  }
  if (user.locked_until && new Date(user.locked_until) > new Date()) {
    return res.status(423).json({ message: 'Sign-in is temporarily locked. Try again later.' })
  }

  if (!await verifyPassword(password, user.password_hash)) {
    await pool.query(`
      UPDATE users
      SET failed_login_attempts = failed_login_attempts + 1,
        locked_until = CASE WHEN failed_login_attempts + 1 >= 5
          THEN NOW() + INTERVAL '15 minutes' ELSE locked_until END
      WHERE user_id = $1
    `, [user.user_id])
    return res.status(401).json({ message: 'Username or password is incorrect.' })
  }
  if (!staffRoles.includes(user.role)) {
    return res.status(403).json({ message: 'This account does not have a supported staff role.' })
  }

  await pool.query(
    'UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE user_id = $1',
    [user.user_id],
  )
  const token = createToken()
  await pool.query('DELETE FROM auth_session WHERE expires_at <= NOW()')
  await pool.query(
    'INSERT INTO auth_session (user_id, token_hash, expires_at) VALUES ($1, $2, NOW() + INTERVAL \'8 hours\')',
    [user.user_id, hashToken(token)],
  )
  await pool.query(
    'INSERT INTO system_log (user_id, action_type) VALUES ($1, $2)',
    [user.user_id, 'Staff signed in'],
  )
  setSessionCookie(res, token)
  res.setHeader('Cache-Control', 'no-store')
  res.json({ user: publicStaffUser(user) })
}))

app.get('/api/auth/session', requireDatabase, requireStaff(), (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.json({ user: publicStaffUser(req.staffUser) })
})

app.post('/api/auth/logout', requireDatabase, asyncRoute(async (req, res) => {
  const token = cookieValue(req, sessionCookieName)
  if (token) {
    await pool.query('DELETE FROM auth_session WHERE token_hash = $1', [hashToken(token)])
  }
  setSessionCookie(res, '', 0)
  res.status(204).end()
}))

app.post('/api/public/reports', requireDatabase, asyncRoute(async (req, res) => {
  const {
    reporter_name,
    reporter_contact,
    location_latitude,
    location_longitude,
    landmark,
    people_affected,
    need_type,
    photo_data_url,
    privacy_acknowledged,
  } = req.body
  const latitude = Number(location_latitude)
  const longitude = Number(location_longitude)
  const name = typeof reporter_name === 'string' ? reporter_name.trim() : ''
  const contact = typeof reporter_contact === 'string' ? reporter_contact.trim() : ''
  const validNeeds = ['Rescue', 'Evacuation', 'Medical', 'Food', 'Water', 'Shelter', 'Other']
  const photoMatch = typeof photo_data_url === 'string'
    ? photo_data_url.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/)
    : null
  if (
    name.length < 2 || name.length > 120 ||
    !/^[+0-9() .-]{7,24}$/.test(contact) ||
    !Number.isInteger(Number(people_affected)) || Number(people_affected) < 1 || Number(people_affected) > 10000 ||
    !validNeeds.includes(need_type) ||
    !Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
    !Number.isFinite(longitude) || longitude < -180 || longitude > 180 ||
    typeof landmark !== 'string' || landmark.trim().length < 3 || landmark.trim().length > 300 ||
    privacy_acknowledged !== true || !photoMatch
  ) {
    return res.status(400).json({
      message: 'Provide your name and contact, Bulihan map pin and landmark, affected residents, type of need, privacy acknowledgement, and a camera photo.',
    })
  }

  const photo = Buffer.from(photoMatch[1], 'base64')
  if (photo.length < 4 || photo.length > 4 * 1024 * 1024 || photo[0] !== 0xff || photo[1] !== 0xd8 || photo[2] !== 0xff) {
    return res.status(400).json({ message: 'The camera photo must be a JPEG smaller than 4 MB. Retake the photo and try again.' })
  }

  const client = await pool.connect()
  const trackingCode = createToken()
  try {
    await client.query('BEGIN')
    const { rows: nodes } = await client.query('SELECT node_id, latitude, longitude FROM road_node')
    const nearestNode = nodes.reduce((nearest, node) => {
      if (!nearest) return node
      const currentDistance = (Number(node.latitude) - latitude) ** 2 + (Number(node.longitude) - longitude) ** 2
      const nearestDistance = (Number(nearest.latitude) - latitude) ** 2 + (Number(nearest.longitude) - longitude) ** 2
      return currentDistance < nearestDistance ? node : nearest
    }, null)
    const { rows } = await client.query(`
      INSERT INTO incident (
        reported_by, location_node_id, people_affected, urgency_level, status,
        barangay, location_latitude, location_longitude, reporter_name,
        reporter_contact, need_type, landmark, verification_status, source,
        report_photo, report_photo_mime, tracking_code_hash
      )
      VALUES (NULL, $1, $2, 'Medium', 'Pending', 'Bulihan', $3, $4, $5, $6, $7, $8,
        'Pending verification', 'Resident', $9, 'image/jpeg', $10)
      RETURNING incident_id, submitted_at
    `, [
      nearestNode?.node_id ?? null,
      Number(people_affected),
      latitude,
      longitude,
      name,
      contact,
      need_type,
      landmark.trim(),
      photo,
      hashToken(trackingCode),
    ])
    const incident = rows[0]
    await client.query(
      'INSERT INTO system_log (user_id, action_type) VALUES (NULL, $1)',
      [`Resident submitted incident ${incident.incident_id}`],
    )
    await client.query(`
      INSERT INTO staff_notification (user_id, incident_id, title, message)
      SELECT user_id, $1, 'New report awaiting verification', 'A resident submitted a report in Bulihan.'
      FROM users
      WHERE role IN ('Coordinator', 'Super Administrator') AND is_active = TRUE
    `, [incident.incident_id])
    await client.query('COMMIT')
    res.status(201).json({
      trackingCode,
      report: {
        reference: `BUL-${incident.incident_id}`,
        status: 'Pending verification',
        submittedAt: incident.submitted_at,
      },
    })
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}))

app.post('/api/public/reports/lookup', requireDatabase, asyncRoute(async (req, res) => {
  const trackingCode = typeof req.body.tracking_code === 'string' ? req.body.tracking_code.trim() : ''
  if (!/^[A-Za-z0-9_-]{40,48}$/.test(trackingCode)) {
    return res.status(400).json({ message: 'Enter the private report tracking code you received after submission.' })
  }
  const { rows } = await pool.query(`
    SELECT incident_id, barangay, need_type, status, verification_status,
      rejection_reason, submitted_at, updated_at
    FROM incident
    WHERE tracking_code_hash = $1
  `, [hashToken(trackingCode)])
  if (!rows.length) return res.status(404).json({ message: 'No report matched that tracking code.' })
  res.json({ report: { ...rows[0], reference: `BUL-${rows[0].incident_id}` } })
}))

app.get('/api/incidents/:id/photo', requireDatabase, requireStaff('Coordinator', 'Barangay personnel', 'Dispatcher'), asyncRoute(async (req, res) => {
  if (!positiveId(req.params.id)) return res.status(400).json({ message: 'Incident ID must be a positive integer.' })
  const parameters = [Number(req.params.id)]
  let visibility = ''
  if (req.staffUser.role === 'Dispatcher') {
    parameters.push(req.staffUser.unit_id)
    visibility = 'AND EXISTS (SELECT 1 FROM dispatch d WHERE d.incident_id = i.incident_id AND d.unit_id = $2)'
  } else if (req.staffUser.role === 'Barangay personnel') {
    parameters.push(req.staffUser.user_id)
    visibility = 'AND i.reported_by = $2'
  }
  const { rows } = await pool.query(`
    SELECT i.report_photo, i.report_photo_mime
    FROM incident i
    WHERE i.incident_id = $1 ${visibility}
  `, parameters)
  if (!rows.length || !rows[0].report_photo) return res.status(404).json({ message: 'Report photo not found.' })
  res.setHeader('Content-Type', rows[0].report_photo_mime || 'application/octet-stream')
  res.setHeader('Cache-Control', 'private, no-store')
  res.send(rows[0].report_photo)
}))

app.patch('/api/incidents/:id/verification', requireDatabase, requireStaff('Coordinator'), asyncRoute(async (req, res) => {
  if (!positiveId(req.params.id)) return res.status(400).json({ message: 'Incident ID must be a positive integer.' })
  const action = req.body.action
  const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : ''
  if (!['Verify', 'Reject'].includes(action)) return res.status(400).json({ message: 'Choose Verify or Reject.' })
  if (action === 'Reject' && (reason.length < 5 || reason.length > 500)) {
    return res.status(400).json({ message: 'Enter a rejection reason between 5 and 500 characters.' })
  }

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const verificationStatus = action === 'Verify' ? 'Verified' : 'Rejected'
    const incidentStatus = action === 'Verify' ? 'Pending' : 'Rejected'
    const { rows } = await client.query(`
      UPDATE incident
      SET verification_status = $1, status = $2, rejection_reason = $3,
        verified_by = $4, verified_at = NOW(), updated_at = NOW()
      WHERE incident_id = $5 AND verification_status = 'Pending verification'
      RETURNING incident_id, status, verification_status, rejection_reason, verified_at
    `, [verificationStatus, incidentStatus, action === 'Reject' ? reason : null, req.staffUser.user_id, Number(req.params.id)])
    if (!rows.length) {
      await client.query('ROLLBACK')
      return res.status(409).json({ message: 'The report is no longer pending verification.' })
    }

    await client.query(
      'INSERT INTO system_log (user_id, action_type) VALUES ($1, $2)',
      [req.staffUser.user_id, `${action === 'Verify' ? 'Verified' : 'Rejected'} incident ${req.params.id}${action === 'Reject' ? `: ${reason}` : ''}`],
    )
    await client.query(`
      INSERT INTO staff_notification (user_id, incident_id, title, message)
      SELECT user_id, $1, $2, $3
      FROM users
      WHERE user_id = (SELECT reported_by FROM incident WHERE incident_id = $1)
    `, [
      Number(req.params.id),
      action === 'Reject' ? 'Report rejected' : 'Report verified',
      action === 'Reject' ? `Your report was rejected: ${reason}` : 'Your report has been verified.',
    ])
    await client.query('COMMIT')
    res.json({ incident: rows[0] })
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}))

app.get('/api/notifications', requireDatabase, requireStaff(), asyncRoute(async (req, res) => {
  const { rows } = await pool.query(`
    SELECT notification_id, incident_id, title, message, created_at, read_at
    FROM staff_notification
    WHERE user_id = $1
    ORDER BY created_at DESC
    LIMIT 100
  `, [req.staffUser.user_id])
  res.json({ notifications: rows })
}))

app.patch('/api/notifications/read', requireDatabase, requireStaff(), asyncRoute(async (req, res) => {
  await pool.query('UPDATE staff_notification SET read_at = NOW() WHERE user_id = $1 AND read_at IS NULL', [req.staffUser.user_id])
  res.status(204).end()
}))

app.get('/api/users', requireDatabase, requireStaff('Administrator'), asyncRoute(async (_req, res) => {
  const { rows } = await pool.query(`
    SELECT u.user_id, u.full_name, u.username, u.role, u.unit_id, u.is_active, u.created_at
    FROM users u
    ORDER BY u.full_name, u.user_id
  `)
  res.json({ users: rows })
}))

app.post('/api/users', requireDatabase, requireStaff('Administrator'), asyncRoute(async (req, res) => {
  const fullName = typeof req.body.full_name === 'string' ? req.body.full_name.trim() : ''
  const username = typeof req.body.username === 'string' ? req.body.username.trim().toLowerCase() : ''
  const password = typeof req.body.password === 'string' ? req.body.password : ''
  const role = req.body.role
  const unitId = req.body.unit_id ? Number(req.body.unit_id) : null
  if (
    fullName.length < 2 || fullName.length > 120 ||
    !/^[a-z0-9._-]{3,64}$/.test(username) ||
    password.length < 12 || password.length > 1024 ||
    !accountAssignableRoles.includes(role) ||
    (role === 'Dispatcher' && !positiveId(unitId)) ||
    (unitId !== null && !positiveId(unitId))
  ) {
    return res.status(400).json({ message: 'Provide a name, valid username, 12+ character password, staff role, and a unit for Dispatchers.' })
  }
  const passwordHash = await hashPassword(password)
  try {
    const { rows } = await pool.query(`
      INSERT INTO users (full_name, username, password_hash, role, unit_id, is_active)
      VALUES ($1, $2, $3, $4, $5, TRUE)
      RETURNING user_id, full_name, username, role, unit_id, is_active, created_at
    `, [fullName, username, passwordHash, role, unitId])
    await pool.query('INSERT INTO system_log (user_id, action_type) VALUES ($1, $2)', [
      req.staffUser.user_id,
      `Created ${role} account ${username}`,
    ])
    res.status(201).json({ user: rows[0] })
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ message: 'That username is already in use.' })
    throw error
  }
}))

app.patch('/api/users/:id/profile', requireDatabase, requireStaff('Administrator'), asyncRoute(async (req, res) => {
  if (!positiveId(req.params.id)) return res.status(400).json({ message: 'User ID must be a positive integer.' })
  const fullName = typeof req.body.full_name === 'string' ? req.body.full_name.trim() : ''
  const username = typeof req.body.username === 'string' ? req.body.username.trim().toLowerCase() : ''
  const password = typeof req.body.password === 'string' ? req.body.password : ''
  if (
    fullName.length < 2 || fullName.length > 120 ||
    !/^[a-z0-9._-]{3,64}$/.test(username) ||
    (password.length > 0 && (password.length < 12 || password.length > 1024))
  ) {
    return res.status(400).json({ message: 'Provide a name, valid username, and either a blank password or one with at least 12 characters.' })
  }

  const passwordHash = password ? await hashPassword(password) : null
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const { rows: targetUsers } = await client.query(
      'SELECT user_id, role FROM users WHERE user_id = $1 FOR UPDATE',
      [Number(req.params.id)],
    )
    if (!targetUsers.length) {
      await client.query('ROLLBACK')
      return res.status(404).json({ message: 'Staff account not found.' })
    }
    if (targetUsers[0].role === 'Super Administrator' && req.staffUser.role !== 'Super Administrator') {
      await client.query('ROLLBACK')
      return res.status(403).json({ message: 'Only a Super Administrator can manage a Super Administrator account.' })
    }
    const { rows } = await client.query(`
      UPDATE users
      SET full_name = $1, username = $2,
          password_hash = COALESCE($3, password_hash), updated_at = NOW()
      WHERE user_id = $4
      RETURNING user_id, full_name, username, role, unit_id, is_active, created_at
    `, [fullName, username, passwordHash, targetUsers[0].user_id])
    if (passwordHash) {
      await client.query(
        'DELETE FROM auth_session WHERE user_id = $1 AND ($2 IS NULL OR session_id <> $2)',
        [targetUsers[0].user_id, targetUsers[0].user_id === req.staffUser.user_id ? req.staffUser.session_id : null],
      )
    }
    await client.query('INSERT INTO system_log (user_id, action_type) VALUES ($1, $2)', [
      req.staffUser.user_id,
      `Updated account profile for ${rows[0].username}${passwordHash ? ' and reset password' : ''}`,
    ])
    await client.query('COMMIT')
    res.json({ user: rows[0] })
  } catch (error) {
    await client.query('ROLLBACK')
    if (error.code === '23505') return res.status(409).json({ message: 'That username is already in use.' })
    throw error
  } finally {
    client.release()
  }
}))

app.patch('/api/users/:id/active', requireDatabase, requireStaff('Administrator'), asyncRoute(async (req, res) => {
  if (!positiveId(req.params.id)) return res.status(400).json({ message: 'User ID must be a positive integer.' })
  if (typeof req.body.is_active !== 'boolean') return res.status(400).json({ message: 'Choose whether the account is active.' })
  if (Number(req.params.id) === req.staffUser.user_id && !req.body.is_active) {
    return res.status(400).json({ message: 'You cannot disable your own account.' })
  }
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const { rows: targetUsers } = await client.query(
      'SELECT user_id, username, role, is_active FROM users WHERE user_id = $1 FOR UPDATE',
      [Number(req.params.id)],
    )
    if (!targetUsers.length) {
      await client.query('ROLLBACK')
      return res.status(404).json({ message: 'Staff account not found.' })
    }
    const target = targetUsers[0]
    if (target.role === 'Super Administrator' && req.staffUser.role !== 'Super Administrator') {
      await client.query('ROLLBACK')
      return res.status(403).json({ message: 'Only a Super Administrator can manage a Super Administrator account.' })
    }
    if (target.role === 'Super Administrator' && !req.body.is_active && target.is_active) {
      const { rows: activeSuperAdmins } = await client.query(
        "SELECT COUNT(*)::integer AS active_count FROM users WHERE role = 'Super Administrator' AND is_active = TRUE AND user_id <> $1",
        [target.user_id],
      )
      if (activeSuperAdmins[0].active_count === 0) {
        await client.query('ROLLBACK')
        return res.status(409).json({ message: 'At least one active Super Administrator must remain.' })
      }
    }
    const { rows } = await client.query(
      'UPDATE users SET is_active = $1, updated_at = NOW() WHERE user_id = $2 RETURNING user_id, full_name, username, role, is_active',
      [req.body.is_active, target.user_id],
    )
    if (!req.body.is_active) await client.query('DELETE FROM auth_session WHERE user_id = $1', [target.user_id])
    await client.query('INSERT INTO system_log (user_id, action_type) VALUES ($1, $2)', [
      req.staffUser.user_id,
      `${req.body.is_active ? 'Enabled' : 'Disabled'} account ${rows[0].username}`,
    ])
    await client.query('COMMIT')
    res.json({ user: rows[0] })
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}))

app.patch('/api/users/:id/role', requireDatabase, requireStaff('Administrator'), asyncRoute(async (req, res) => {
  if (!positiveId(req.params.id)) return res.status(400).json({ message: 'User ID must be a positive integer.' })
  const { role } = req.body
  const unitId = req.body.unit_id ? Number(req.body.unit_id) : null
  if (!accountAssignableRoles.includes(role) || (role === 'Dispatcher' && !positiveId(unitId)) || (unitId !== null && !positiveId(unitId))) {
    return res.status(400).json({ message: 'Choose a supported staff role and set a unit for Dispatchers.' })
  }
  if (Number(req.params.id) === req.staffUser.user_id && role !== req.staffUser.role) {
    return res.status(400).json({ message: 'You cannot change your own role.' })
  }

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const { rows: targetUsers } = await client.query(
      'SELECT user_id, role, is_active FROM users WHERE user_id = $1 FOR UPDATE',
      [Number(req.params.id)],
    )
    if (!targetUsers.length) {
      await client.query('ROLLBACK')
      return res.status(404).json({ message: 'Staff account not found.' })
    }
    if (targetUsers[0].role === 'Super Administrator' && req.staffUser.role !== 'Super Administrator') {
      await client.query('ROLLBACK')
      return res.status(403).json({ message: 'Only a Super Administrator can manage a Super Administrator account.' })
    }
    if (targetUsers[0].role === 'Super Administrator' && targetUsers[0].is_active) {
      const { rows: activeSuperAdmins } = await client.query(
        "SELECT COUNT(*)::integer AS active_count FROM users WHERE role = 'Super Administrator' AND is_active = TRUE AND user_id <> $1",
        [targetUsers[0].user_id],
      )
      if (activeSuperAdmins[0].active_count === 0) {
        await client.query('ROLLBACK')
        return res.status(409).json({ message: 'At least one active Super Administrator must remain.' })
      }
    }
    if (targetUsers[0].role === 'Administrator' && role !== 'Administrator') {
      const { rows: admins } = await client.query(
        "SELECT COUNT(*)::integer AS active_admins FROM users WHERE role = 'Administrator' AND is_active = TRUE AND user_id <> $1",
        [Number(req.params.id)],
      )
      if (admins[0].active_admins === 0) {
        await client.query('ROLLBACK')
        return res.status(409).json({ message: 'At least one other active Administrator must remain.' })
      }
    }

    const { rows } = await client.query(`
      UPDATE users
      SET role = $1, unit_id = $2, updated_at = NOW()
      WHERE user_id = $3
      RETURNING user_id, full_name, username, role, unit_id, is_active, created_at
    `, [role, role === 'Dispatcher' ? unitId : null, Number(req.params.id)])
    await client.query('INSERT INTO system_log (user_id, action_type) VALUES ($1, $2)', [
      req.staffUser.user_id,
      `Changed account ${rows[0].username} role to ${role}`,
    ])
    await client.query('COMMIT')
    res.json({ user: rows[0] })
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}))

app.get('/api/incidents', requireDatabase, requireStaff('Coordinator', 'Barangay personnel', 'Dispatcher'), asyncRoute(async (req, res) => {
  const parameters = []
  let visibility = ''
  if (req.staffUser.role === 'Barangay personnel') {
    parameters.push(req.staffUser.user_id)
    visibility = 'WHERE i.reported_by = $1'
  } else if (req.staffUser.role === 'Dispatcher') {
    parameters.push(req.staffUser.unit_id)
    visibility = 'WHERE EXISTS (SELECT 1 FROM dispatch d WHERE d.incident_id = i.incident_id AND d.unit_id = $1)'
  }
  const { rows } = await pool.query(`
    SELECT i.incident_id, i.reported_by, u.full_name AS reporter_name, u.role AS reporter_role,
      i.location_node_id, i.people_affected, i.urgency_level, i.status, i.barangay,
      i.location_latitude, i.location_longitude, n.node_type, n.latitude, n.longitude,
      i.need_type, i.landmark, i.verification_status, i.rejection_reason, i.source,
      i.submitted_at, i.updated_at, i.verified_at, v.full_name AS verifier_name,
      i.report_photo IS NOT NULL AS has_photo
    FROM incident i
    LEFT JOIN road_node n ON n.node_id = i.location_node_id
    LEFT JOIN users u ON u.user_id = i.reported_by
    LEFT JOIN users v ON v.user_id = i.verified_by
    ${visibility}
    ORDER BY i.incident_id DESC
  `, parameters)
  res.json(rows)
}))


app.post('/api/incidents', requireDatabase, requireStaff('Coordinator', 'Barangay personnel'), asyncRoute(async (req, res) => {
  const {
    location_node_id,
    people_affected,
    urgency_level,
    barangay,
    location_latitude,
    location_longitude,
    photo_data_url,
  } = req.body;

  const isBarangayPersonnel = req.staffUser.role === 'Barangay personnel'
  const source = isBarangayPersonnel ? 'Barangay personnel' : req.body.source
  const photoMatch = typeof photo_data_url === 'string'
    ? photo_data_url.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/)
    : null
  const photo = photoMatch ? Buffer.from(photoMatch[1], 'base64') : null
  const hasLatitude = location_latitude !== undefined && location_latitude !== null && location_latitude !== ''
  const hasLongitude = location_longitude !== undefined && location_longitude !== null && location_longitude !== ''
  const latitude = hasLatitude ? Number(location_latitude) : null
  const longitude = hasLongitude ? Number(location_longitude) : null
  if (
    !positiveId(location_node_id) ||
    !positiveId(people_affected) ||
    !['Critical', 'High', 'Medium', 'Low'].includes(urgency_level) ||
    (isBarangayPersonnel ? !photoMatch : !['Phone', 'Message'].includes(source)) ||
    (photo_data_url !== undefined && !photoMatch) ||
    (photo && (photo.length < 4 || photo.length > 4 * 1024 * 1024 || photo[0] !== 0xff || photo[1] !== 0xd8 || photo[2] !== 0xff)) ||
    (hasLatitude !== hasLongitude) ||
    (hasLatitude && (
      !Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
      !Number.isFinite(longitude) || longitude < -180 || longitude > 180
    )) ||
    (barangay !== undefined && (typeof barangay !== 'string' || !barangay.trim()))
  ) {
    return res.status(400).json({
      message: 'Provide a valid Bulihan road location, affected residents, urgency, and source. Barangay personnel must include a camera JPEG photo.',
    });
  }

  const client = await pool.connect();
  let incident;

  // 1. Save the incident in PostgreSQL.
  try {
    await client.query('BEGIN');

    const { rows } = await client.query(
      `INSERT INTO incident
        (reported_by, location_node_id, people_affected, urgency_level, status,
         barangay, location_latitude, location_longitude, source, verification_status,
         report_photo, report_photo_mime, verified_by, verified_at)
       VALUES ($1, $2, $3, $4, 'Pending', $5, $6, $7, $8, $9, $10, $11,
         CASE WHEN $9 = 'Verified' THEN $1 ELSE NULL END,
         CASE WHEN $9 = 'Verified' THEN NOW() ELSE NULL END)
       RETURNING incident_id, reported_by, location_node_id,
                 people_affected, urgency_level, status, barangay,
                 location_latitude, location_longitude, source, verification_status,
                 submitted_at, report_photo IS NOT NULL AS has_photo`,
      [
        req.staffUser.user_id,
        Number(location_node_id),
        Number(people_affected),
        urgency_level,
        typeof barangay === 'string' ? barangay.trim() : null,
        latitude,
        longitude,
        source,
        isBarangayPersonnel ? 'Pending verification' : 'Verified',
        photo,
        photo ? 'image/jpeg' : null,
      ],
    );

    incident = rows[0];

    await createLog(
      client,
      req.staffUser.user_id,
      `Created ${source} incident ${incident.incident_id}`,
    );
    if (isBarangayPersonnel) {
      await client.query(`
        INSERT INTO staff_notification (user_id, incident_id, title, message)
        SELECT user_id, $1, 'New report awaiting verification', 'Barangay personnel submitted a report in Bulihan.'
        FROM users
        WHERE role IN ('Coordinator', 'Super Administrator') AND is_active = TRUE
      `, [incident.incident_id])
    }

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }

  res.status(201).json({ incident })
}));


app.get('/api/units', requireDatabase, requireStaff('Coordinator', 'Dispatcher', 'Administrator'), asyncRoute(async (req, res) => {
  const ownUnit = req.staffUser.role === 'Dispatcher'
  if (ownUnit && !req.staffUser.unit_id) return res.json([])
  const { rows } = await pool.query(`
    SELECT u.unit_id, u.unit_type, u.current_node_id, u.capacity, u.status,
      n.node_type, n.latitude, n.longitude
    FROM rescue_unit u
    LEFT JOIN road_node n ON n.node_id = u.current_node_id
    ${ownUnit ? 'WHERE u.unit_id = $1' : ''}
    ORDER BY u.unit_id
  `, ownUnit ? [req.staffUser.unit_id] : [])
  res.json(rows)
}))

app.patch('/api/units/:id', requireDatabase, requireStaff('Coordinator'), asyncRoute(async (req, res) => {
  const { status } = req.body
  if (!positiveId(req.params.id)) return res.status(400).json({ message: 'Unit id must be a positive integer' })
  if (!['Available', 'Unavailable'].includes(status)) return res.status(400).json({ message: 'Coordinator unit status changes may set Available or Unavailable.' })
  const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : ''
  if (status === 'Unavailable' && (reason.length < 5 || reason.length > 300)) {
    return res.status(400).json({ message: 'Enter a reason of 5–300 characters when making a unit unavailable.' })
  }

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const { rows: currentUnits } = await client.query(
      'SELECT unit_id, status FROM rescue_unit WHERE unit_id = $1 FOR UPDATE',
      [Number(req.params.id)],
    )
    if (!currentUnits.length) {
      await client.query('ROLLBACK')
      return res.status(404).json({ message: 'Rescue unit not found' })
    }
    if (status === 'Available' && currentUnits[0].status === 'Unavailable' && req.body.confirm_return !== true) {
      await client.query('ROLLBACK')
      return res.status(409).json({ message: 'Coordinator confirmation is required to return an unavailable unit to Available.' })
    }
    if (status === 'Available') {
      const { rows: committed } = await client.query(
        "SELECT 1 FROM dispatch WHERE unit_id = $1 AND status IN ('Assigned', 'En route') LIMIT 1",
        [Number(req.params.id)],
      )
      if (committed.length) {
        await client.query('ROLLBACK')
        return res.status(409).json({ message: 'Complete or reassign the active dispatch before returning this unit to Available.' })
      }
    }
    const { rows } = await client.query(
      'UPDATE rescue_unit SET status = $1, unavailable_reason = $2 WHERE unit_id = $3 RETURNING unit_id, current_node_id, capacity, status, unavailable_reason',
      [status, status === 'Unavailable' ? reason : null, Number(req.params.id)],
    )
    await createLog(client, req.staffUser.user_id, `Updated rescue unit ${req.params.id} to ${status}${reason ? `: ${reason}` : ''}`)
    const proposals = []
    if (status === 'Unavailable') {
      const { rows: activeDispatches } = await client.query(`
        SELECT d.dispatch_id, d.incident_id, d.status AS dispatch_status,
          i.location_node_id, i.people_affected
        FROM dispatch d
        JOIN incident i ON i.incident_id = d.incident_id
        WHERE d.unit_id = $1 AND d.status IN ('Assigned', 'En route')
        FOR UPDATE OF d, i
      `, [Number(req.params.id)])
      if (activeDispatches.length) {
        const network = await loadRoadNetwork(client)
        const { rows: availableUnits } = await client.query(`
          SELECT unit_id, unit_type, current_node_id, capacity, status
          FROM rescue_unit
          WHERE status = 'Available'
          ORDER BY unit_id
        `)
        for (const dispatch of activeDispatches) {
          const replacement = recommendReplacement({
            units: availableUnits,
            incident: dispatch,
            excludedUnitId: Number(req.params.id),
            nodes: network.nodes,
            edges: network.edges,
          })
          if (replacement) {
            availableUnits.splice(availableUnits.indexOf(replacement.unit), 1)
          }
          const route = replacement?.path || null
          const replacementName = replacement
            ? `Rescue Unit ${replacement.unit.unit_id}`
            : 'No eligible unit is currently available'
          const proposalReason = `${reason} ${replacement
            ? `Proposed replacement: ${replacementName}.`
            : 'No available unit has sufficient capacity and a verified passable route; coordinator review is required.'}`
          const { rows: proposalRows } = await client.query(`
            INSERT INTO dispatch_route_proposal (
              dispatch_id, proposed_by, reason, node_ids, edge_ids,
              total_distance, route_status, proposal_type, replacement_unit_id
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'Unit replacement', $8)
            ON CONFLICT (dispatch_id) WHERE status = 'Pending'
            DO UPDATE SET proposed_by = EXCLUDED.proposed_by, reason = EXCLUDED.reason,
              node_ids = EXCLUDED.node_ids, edge_ids = EXCLUDED.edge_ids,
              total_distance = EXCLUDED.total_distance, route_status = EXCLUDED.route_status,
              proposal_type = EXCLUDED.proposal_type,
              replacement_unit_id = EXCLUDED.replacement_unit_id,
              created_at = NOW()
            RETURNING proposal_id
          `, [
            dispatch.dispatch_id,
            req.staffUser.user_id,
            proposalReason,
            JSON.stringify(route?.nodeIds || []),
            JSON.stringify(route?.edgeIds || []),
            route?.distanceKm ?? null,
            route ? 'Active' : 'Unreachable',
            replacement?.unit.unit_id ?? null,
          ])
          proposals.push({
            proposal_id: String(proposalRows[0].proposal_id),
            dispatch_id: String(dispatch.dispatch_id),
            replacement_unit_id: replacement?.unit.unit_id ?? null,
          })
        }
        const dispatchIds = activeDispatches.map((dispatch) => dispatch.dispatch_id)
        const message = `Rescue Unit ${req.params.id} is unavailable. Active dispatches ${dispatchIds.join(', ')} need coordinator review.`
        await createLog(client, req.staffUser.user_id, message)
        await client.query(`
          INSERT INTO staff_notification (user_id, incident_id, title, message)
          SELECT DISTINCT users.user_id, dispatch_rows.incident_id, 'Unavailable unit needs review', $1
          FROM users
          JOIN (
            SELECT d.incident_id, d.unit_id
            FROM dispatch d
            WHERE d.dispatch_id = ANY($2::integer[])
          ) dispatch_rows ON (
            users.role IN ('Coordinator', 'Super Administrator')
            OR (users.role = 'Dispatcher' AND users.unit_id = dispatch_rows.unit_id)
          )
          WHERE users.is_active = TRUE
        `, [message, dispatchIds])
      }
    }
    await client.query('COMMIT')
    res.json({ unit: rows[0], proposals })
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}))

app.get('/api/roads/nodes', requireDatabase, asyncRoute(async (_req, res) => {
  const { rows } = await pool.query(`
    SELECT node_id, COALESCE(to_jsonb(n)->>'name', to_jsonb(n)->>'road_name',
      to_jsonb(n)->>'street_name', 'Road node ' || n.node_id) AS name,
      node_type, latitude, longitude
    FROM road_node n
    ORDER BY node_id
  `)
  res.json(rows)
}))

app.get('/api/roads/edges', requireDatabase, asyncRoute(async (_req, res) => {
  const { rows } = await pool.query(`${roadEdgeStatusSql} ORDER BY e.edge_id`)
  res.json(rows)
}))

app.patch('/api/roads/edges/:id', requireDatabase, requireStaff('Coordinator'), (_req, res) => (
  res.status(409).json({ message: 'Road status must be changed by verifying or updating a road report.' })
))

app.post('/api/road-reports', requireDatabase, requireStaff('Barangay personnel', 'Dispatcher'), asyncRoute(async (req, res) => {
  const edgeId = Number(req.body.edge_id)
  const isPassable = req.body.is_passable
  const photoMatch = typeof req.body.photo_data_url === 'string'
    ? req.body.photo_data_url.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/)
    : null
  const photo = photoMatch ? Buffer.from(photoMatch[1], 'base64') : null
  if (!positiveId(edgeId) || typeof isPassable !== 'boolean' || !photo ||
    photo.length < 4 || photo.length > 4 * 1024 * 1024 ||
    photo[0] !== 0xff || photo[1] !== 0xd8 || photo[2] !== 0xff) {
    return res.status(400).json({ message: 'Choose a Bulihan road, mark it Passable or Impassable, and attach a camera JPEG photo under 4 MB.' })
  }
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const { rows: edges } = await client.query('SELECT edge_id FROM road_edge WHERE edge_id = $1', [edgeId])
    if (!edges.length) {
      await client.query('ROLLBACK')
      return res.status(404).json({ message: 'That road segment is not in the selected Bulihan road network.' })
    }
    const { rows } = await client.query(`
      INSERT INTO road_report (edge_id, reported_by, source, is_passable, report_photo, report_photo_mime)
      VALUES ($1, $2, $3, $4, $5, 'image/jpeg')
      RETURNING road_report_id, edge_id, is_passable, verification_status, received_at
    `, [edgeId, req.staffUser.user_id, req.staffUser.role, isPassable, photo])
    await createLog(client, req.staffUser.user_id, `Submitted road report ${rows[0].road_report_id} for edge ${edgeId}`)
    await client.query(`
      INSERT INTO staff_notification (user_id, title, message)
      SELECT user_id, 'Road report awaiting verification', $1
      FROM users
      WHERE role IN ('Coordinator', 'Super Administrator') AND is_active = TRUE
    `, [`A ${isPassable ? 'Passable' : 'Impassable'} report was submitted for road edge ${edgeId}.`])
    await client.query('COMMIT')
    res.status(201).json({ report: rows[0] })
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}))

app.get('/api/road-reports', requireDatabase, requireStaff('Coordinator'), asyncRoute(async (_req, res) => {
  const { rows } = await pool.query(`
    SELECT rr.road_report_id, rr.edge_id, rr.source, rr.is_passable,
      rr.verification_status, rr.rejection_reason, rr.received_at,
      rr.verified_at, rr.expires_at, rr.updated_at, rr.verified_by,
      reporter.full_name AS reporter_name, verifier.full_name AS verifier_name,
      rr.report_photo IS NOT NULL AS has_photo,
      COALESCE(to_jsonb(e)->>'name', to_jsonb(e)->>'road_name', 'Road edge ' || e.edge_id) AS road_name,
      COALESCE(to_jsonb(a)->>'name', to_jsonb(a)->>'road_name', 'Road node ' || a.node_id) AS from_name,
      COALESCE(to_jsonb(b)->>'name', to_jsonb(b)->>'road_name', 'Road node ' || b.node_id) AS to_name
    FROM road_report rr
    JOIN road_edge e ON e.edge_id = rr.edge_id
    LEFT JOIN road_node a ON a.node_id = e.from_node_id
    LEFT JOIN road_node b ON b.node_id = e.to_node_id
    LEFT JOIN users reporter ON reporter.user_id = rr.reported_by
    LEFT JOIN users verifier ON verifier.user_id = rr.verified_by
    WHERE rr.verification_status IN ('Pending verification', 'Verified')
    ORDER BY CASE WHEN rr.verification_status = 'Pending verification' THEN 0
      WHEN rr.expires_at <= NOW() THEN 1 ELSE 2 END,
      rr.received_at DESC
  `)
  res.json({ reports: rows })
}))

app.get('/api/road-reports/:id/photo', requireDatabase, requireStaff('Coordinator'), asyncRoute(async (req, res) => {
  if (!positiveId(req.params.id)) return res.status(400).json({ message: 'Road report ID must be a positive integer.' })
  const { rows } = await pool.query(
    'SELECT report_photo, report_photo_mime FROM road_report WHERE road_report_id = $1',
    [Number(req.params.id)],
  )
  if (!rows.length || !rows[0].report_photo) return res.status(404).json({ message: 'Road report photo not found.' })
  res.setHeader('Content-Type', rows[0].report_photo_mime || 'application/octet-stream')
  res.setHeader('Cache-Control', 'private, no-store')
  res.send(rows[0].report_photo)
}))

app.patch('/api/road-reports/:id/verification', requireDatabase, requireStaff('Coordinator'), asyncRoute(async (req, res) => {
  if (!positiveId(req.params.id)) return res.status(400).json({ message: 'Road report ID must be a positive integer.' })
  const { action } = req.body
  const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : ''
  const isPassable = req.body.is_passable
  if (!['Verify', 'Reject', 'Update'].includes(action) ||
    (action === 'Reject' && (reason.length < 5 || reason.length > 500)) ||
    (action === 'Update' && typeof isPassable !== 'boolean')) {
    return res.status(400).json({ message: 'Choose Verify, Reject with a reason, or Update with a passability status.' })
  }
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const { rows: current } = await client.query(
      'SELECT road_report_id, edge_id, verification_status, expires_at FROM road_report WHERE road_report_id = $1 FOR UPDATE',
      [Number(req.params.id)],
    )
    if (!current.length) {
      await client.query('ROLLBACK')
      return res.status(404).json({ message: 'Road report not found.' })
    }
    if (action === 'Verify' && current[0].verification_status !== 'Pending verification' &&
      !(current[0].verification_status === 'Verified' && current[0].expires_at <= new Date())) {
      await client.query('ROLLBACK')
      return res.status(409).json({ message: 'Only a pending or expired road report can be re-verified.' })
    }
    if (action === 'Update' && current[0].verification_status !== 'Verified') {
      await client.query('ROLLBACK')
      return res.status(409).json({ message: 'Only a verified road report can be updated.' })
    }
    const { rows } = await client.query(`
      UPDATE road_report
      SET is_passable = CASE WHEN $1 = 'Update' THEN $2 ELSE is_passable END,
        verification_status = CASE WHEN $1 = 'Reject' THEN 'Rejected' ELSE 'Verified' END,
        rejection_reason = CASE WHEN $1 = 'Reject' THEN $3 ELSE NULL END,
        verified_by = $4, verified_at = NOW(),
        expires_at = CASE WHEN $1 = 'Reject' THEN NULL ELSE NOW() + INTERVAL '6 hours' END,
        updated_at = NOW()
      WHERE road_report_id = $5
      RETURNING road_report_id, edge_id, is_passable, verification_status,
        rejection_reason, verified_at, expires_at
    `, [action, isPassable, action === 'Reject' ? reason : null, req.staffUser.user_id, Number(req.params.id)])
    const { rows: effective } = await client.query(`
      SELECT CASE WHEN COUNT(DISTINCT is_passable) = 1 THEN BOOL_AND(is_passable) ELSE NULL END AS is_passable,
        COUNT(DISTINCT is_passable) > 1 AS has_conflict
      FROM road_report
      WHERE edge_id = $1 AND verification_status = 'Verified' AND expires_at > NOW()
    `, [current[0].edge_id])
    await createLog(client, req.staffUser.user_id,
      `${action === 'Reject' ? 'Rejected' : action === 'Update' ? 'Updated' : 'Verified'} road report ${req.params.id} for edge ${current[0].edge_id}`)
    if (effective[0].has_conflict) {
      await createLog(client, req.staffUser.user_id, `Conflicting verified reports set road edge ${current[0].edge_id} to Unknown`)
    }
    const activeRoutes = effective[0].is_passable === true ? [] : (await client.query(`
      SELECT d.dispatch_id, d.unit_id, i.location_node_id,
        u.current_node_id, r.node_ids, r.edge_ids,
        r.total_distance, r.status AS route_status
      FROM dispatch d
      JOIN incident i ON i.incident_id = d.incident_id
      JOIN rescue_unit u ON u.unit_id = d.unit_id
      JOIN route r ON r.dispatch_id = d.dispatch_id
      WHERE d.status IN ('Assigned', 'En route')
        AND r.route_id = (
          SELECT MAX(latest.route_id) FROM route latest WHERE latest.dispatch_id = d.dispatch_id
        )
        AND r.edge_ids @> $1::jsonb
      FOR UPDATE OF d, i, u, r
    `, [JSON.stringify([Number(current[0].edge_id)])])).rows
    const proposalIds = []
    if (activeRoutes.length) {
      const network = await loadRoadNetwork(client)
      for (const activeRoute of activeRoutes) {
        const path = shortestPath(network.graph, activeRoute.current_node_id, activeRoute.location_node_id)
        const affectedEdge = network.edges.find((edge) => Number(edge.edge_id) === Number(current[0].edge_id))
        const fromName = network.nodes.find((node) => Number(node.node_id) === Number(affectedEdge?.from_node_id))?.name
        const toName = network.nodes.find((node) => Number(node.node_id) === Number(affectedEdge?.to_node_id))?.name
        const roadName = affectedEdge?.name || `${fromName || 'Road'} → ${toName || 'junction'}`
        const samePath = path
          && activeRoute.route_status === 'Active'
          && Number(activeRoute.total_distance) === Number(path.distanceKm)
          && JSON.stringify((activeRoute.node_ids || []).map(String)) === JSON.stringify(path.nodeIds.map(String))
          && JSON.stringify((activeRoute.edge_ids || []).map(String)) === JSON.stringify(path.edgeIds.map(String))
        if (samePath) continue

        const routeStatus = path ? 'Active' : 'Unreachable'
        const reason = `Verified road report changed ${roadName} to ${effective[0].has_conflict ? 'Unknown due to conflicting reports' : 'Impassable'}.`
        const { rows: proposalRows } = await client.query(`
          INSERT INTO dispatch_route_proposal (
            dispatch_id, proposed_by, reason, node_ids, edge_ids, total_distance, route_status
          ) VALUES ($1, $2, $3, $4, $5, $6, $7)
          ON CONFLICT (dispatch_id) WHERE status = 'Pending'
          DO UPDATE SET proposed_by = EXCLUDED.proposed_by, reason = EXCLUDED.reason,
            node_ids = EXCLUDED.node_ids, edge_ids = EXCLUDED.edge_ids,
            total_distance = EXCLUDED.total_distance, route_status = EXCLUDED.route_status,
            created_at = NOW()
          RETURNING proposal_id
        `, [
          activeRoute.dispatch_id,
          req.staffUser.user_id,
          reason,
          JSON.stringify(path?.nodeIds || []),
          JSON.stringify(path?.edgeIds || []),
          path?.distanceKm ?? null,
          routeStatus,
        ])
        proposalIds.push(String(proposalRows[0].proposal_id))
      }

      if (proposalIds.length) {
        const message = `Verified road report affects active dispatch route(s) ${activeRoutes.map((row) => row.dispatch_id).join(', ')}. Proposed changes need coordinator confirmation.`
        await createLog(client, req.staffUser.user_id, message)
        await client.query(`
          INSERT INTO staff_notification (user_id, incident_id, title, message)
          SELECT user_id, dispatch_rows.incident_id, 'Active route needs coordinator review', $1
          FROM users
          JOIN (
            SELECT DISTINCT d.incident_id, d.unit_id
            FROM dispatch d
            WHERE d.dispatch_id = ANY($2::integer[])
          ) dispatch_rows ON (
            users.role IN ('Coordinator', 'Super Administrator')
            OR (users.role = 'Dispatcher' AND users.unit_id = dispatch_rows.unit_id)
          )
          WHERE users.is_active = TRUE
        `, [message, activeRoutes.map((row) => Number(row.dispatch_id))])
      }
    }
    await client.query('COMMIT')
    res.json({
      report: rows[0],
      roadStatus: effective[0].has_conflict ? 'Unknown' : effective[0].is_passable === null ? 'Unknown' : effective[0].is_passable ? 'Passable' : 'Impassable',
      activeDispatchIds: activeRoutes.map((row) => String(row.dispatch_id)),
      proposalIds,
    })
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}))

app.get('/api/dispatches', requireDatabase, requireStaff('Coordinator', 'Dispatcher'), asyncRoute(async (req, res) => {
  const parameters = []
  let visibility = ''
  if (req.staffUser.role === 'Dispatcher') {
    if (!req.staffUser.unit_id) return res.json({ dispatches: [] })
    parameters.push(req.staffUser.unit_id)
    visibility = 'WHERE d.unit_id = $1'
  }
  const { rows } = await pool.query(`
    SELECT d.dispatch_id, d.unit_id, d.incident_id, d.assigned_by, d.status,
      i.urgency_level, i.status AS incident_status,
      rt.route_id, rt.total_distance, rt.node_ids, rt.edge_ids, rt.status AS route_status
    FROM dispatch d
    LEFT JOIN incident i ON i.incident_id = d.incident_id
    LEFT JOIN LATERAL (
      SELECT route_id, total_distance, node_ids, edge_ids, status
      FROM route
      WHERE route.dispatch_id = d.dispatch_id
      ORDER BY route_id DESC
      LIMIT 1
    ) rt ON TRUE
    ${visibility}
    ORDER BY d.dispatch_id DESC
  `, parameters)
  res.json({ dispatches: rows })
}))

app.get('/api/dispatches/route-proposals', requireDatabase, requireStaff('Coordinator'), asyncRoute(async (_req, res) => {
  const { rows } = await pool.query(`
    SELECT p.proposal_id, p.dispatch_id, p.proposal_type, p.replacement_unit_id,
      p.reason, p.node_ids, p.edge_ids,
      p.total_distance, p.route_status, p.created_at,
      i.incident_id, i.barangay, i.landmark, i.location_node_id,
      u.unit_id, u.unit_type, replacement.unit_type AS replacement_unit_type,
      replacement.current_node_id AS replacement_current_node_id,
      d.status AS dispatch_status,
      proposer.full_name AS proposed_by_name
    FROM dispatch_route_proposal p
    JOIN dispatch d ON d.dispatch_id = p.dispatch_id
    JOIN incident i ON i.incident_id = d.incident_id
    JOIN rescue_unit u ON u.unit_id = d.unit_id
    LEFT JOIN rescue_unit replacement ON replacement.unit_id = p.replacement_unit_id
    LEFT JOIN users proposer ON proposer.user_id = p.proposed_by
    WHERE p.status = 'Pending' AND d.status IN ('Assigned', 'En route')
    ORDER BY p.created_at DESC
  `)
  res.json({ proposals: rows })
}))

app.patch('/api/dispatches/route-proposals/:id', requireDatabase, requireStaff('Coordinator'), asyncRoute(async (req, res) => {
  if (!positiveId(req.params.id)) return res.status(400).json({ message: 'Route proposal ID must be a positive integer.' })
  const decision = req.body.decision
  if (!['Confirm', 'Cancel'].includes(decision)) return res.status(400).json({ message: 'Choose Confirm or Cancel.' })

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const { rows } = await client.query(`
      SELECT p.proposal_id, p.dispatch_id, p.proposal_type, p.replacement_unit_id,
        p.reason, p.node_ids, p.edge_ids,
        p.total_distance, p.route_status, p.status AS proposal_status,
        d.unit_id, d.incident_id, d.status AS dispatch_status,
        i.location_node_id, i.people_affected, u.current_node_id
      FROM dispatch_route_proposal p
      JOIN dispatch d ON d.dispatch_id = p.dispatch_id
      JOIN incident i ON i.incident_id = d.incident_id
      JOIN rescue_unit u ON u.unit_id = d.unit_id
      WHERE p.proposal_id = $1
      FOR UPDATE OF p, d, i, u
    `, [Number(req.params.id)])
    if (!rows.length) {
      await client.query('ROLLBACK')
      return res.status(404).json({ message: 'Route proposal not found.' })
    }
    const proposal = rows[0]
    if (proposal.proposal_status !== 'Pending' || !['Assigned', 'En route'].includes(proposal.dispatch_status)) {
      await client.query('ROLLBACK')
      return res.status(409).json({ message: 'This proposal is no longer pending for an active dispatch.' })
    }

    if (decision === 'Cancel') {
      await client.query(`
        UPDATE dispatch_route_proposal
        SET status = 'Cancelled', resolved_by = $1, resolved_at = NOW()
        WHERE proposal_id = $2
      `, [req.staffUser.user_id, proposal.proposal_id])
      await createLog(client, req.staffUser.user_id, `Cancelled route proposal ${proposal.proposal_id} for dispatch ${proposal.dispatch_id}`)
      await client.query('COMMIT')
      return res.json({ proposal: { proposal_id: proposal.proposal_id, status: 'Cancelled' } })
    }

    let routeOriginNodeId = proposal.current_node_id
    let replacementUnit = null
    if (proposal.proposal_type === 'Unit replacement') {
      if (!proposal.replacement_unit_id) {
        await client.query('ROLLBACK')
        return res.status(409).json({ message: 'No eligible replacement unit is available. Keep this dispatch flagged and retry after unit availability changes.' })
      }
      const { rows: replacementRows } = await client.query(`
        SELECT unit_id, current_node_id, capacity, status
        FROM rescue_unit
        WHERE unit_id = $1
        FOR UPDATE
      `, [proposal.replacement_unit_id])
      replacementUnit = replacementRows[0]
      if (!replacementUnit || replacementUnit.status !== 'Available' ||
        Number(replacementUnit.capacity) < Number(proposal.people_affected ?? 1)) {
        await client.query(`
          UPDATE dispatch_route_proposal
          SET status = 'Cancelled', resolved_by = $1, resolved_at = NOW()
          WHERE proposal_id = $2
        `, [req.staffUser.user_id, proposal.proposal_id])
        await createLog(client, req.staffUser.user_id, `Cancelled stale replacement proposal ${proposal.proposal_id}; replacement unit is no longer eligible`)
        await client.query('COMMIT')
        return res.status(409).json({ message: 'The proposed replacement is no longer available or has insufficient capacity. The proposal was cancelled; review the updated dispatch.' })
      }
      routeOriginNodeId = replacementUnit.current_node_id
    }

    const network = await loadRoadNetwork(client)
    const currentPath = shortestPath(network.graph, routeOriginNodeId, proposal.location_node_id)
    const proposalPathIsCurrent = routeProposalMatchesCurrentPath(proposal, currentPath)
    if (!proposalPathIsCurrent) {
      await client.query(`
        UPDATE dispatch_route_proposal
        SET status = 'Cancelled', resolved_by = $1, resolved_at = NOW()
        WHERE proposal_id = $2
      `, [req.staffUser.user_id, proposal.proposal_id])
      await createLog(client, req.staffUser.user_id, `Cancelled stale route proposal ${proposal.proposal_id}; road network changed`)
      await client.query('COMMIT')
      return res.status(409).json({ message: 'The road network changed after this proposal. It was cancelled; refresh and review the current route.' })
    }

    const { rows: routeRows } = await client.query(`
      INSERT INTO route (dispatch_id, total_distance, node_ids, edge_ids, status)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING route_id, dispatch_id, total_distance, node_ids, edge_ids, status
    `, [
      proposal.dispatch_id,
      currentPath?.distanceKm ?? 0,
      JSON.stringify(currentPath?.nodeIds || []),
      JSON.stringify(currentPath?.edgeIds || []),
      currentPath ? 'Active' : 'Unreachable',
    ])
    if (proposal.proposal_type === 'Unit replacement') {
      await client.query(
        "UPDATE dispatch SET unit_id = $1, assigned_by = $2, status = 'Assigned' WHERE dispatch_id = $3",
        [replacementUnit.unit_id, req.staffUser.user_id, proposal.dispatch_id],
      )
      await client.query(
        "UPDATE incident SET status = 'Assigned', updated_at = NOW() WHERE incident_id = $1",
        [proposal.incident_id],
      )
      await client.query(
        "UPDATE rescue_unit SET status = 'Assigned' WHERE unit_id = $1",
        [replacementUnit.unit_id],
      )
    }
    await client.query(`
      UPDATE dispatch_route_proposal
      SET status = 'Confirmed', resolved_by = $1, resolved_at = NOW()
      WHERE proposal_id = $2
    `, [req.staffUser.user_id, proposal.proposal_id])
    await createLog(client, req.staffUser.user_id, proposal.proposal_type === 'Unit replacement'
      ? `Confirmed replacement unit ${replacementUnit.unit_id} for dispatch ${proposal.dispatch_id}`
      : `Confirmed route proposal ${proposal.proposal_id} for dispatch ${proposal.dispatch_id}`)
    await client.query(`
      INSERT INTO staff_notification (user_id, incident_id, title, message)
      SELECT user_id, $1, 'Dispatch route updated', $2
      FROM users
      WHERE is_active = TRUE AND (
        role IN ('Coordinator', 'Super Administrator') OR (role = 'Dispatcher' AND unit_id = ANY($3::integer[]))
      )
    `, [
      proposal.incident_id,
      proposal.proposal_type === 'Unit replacement'
        ? `Coordinator-confirmed replacement Rescue Unit ${replacementUnit.unit_id} is assigned to dispatch ${proposal.dispatch_id}; its dispatcher must start the route${currentPath ? ` (${Number(currentPath.distanceKm).toFixed(2)} km)` : ' after a passable route is available'}.`
        : currentPath
          ? `The coordinator confirmed a new ${Number(currentPath.distanceKm).toFixed(2)} km route for dispatch ${proposal.dispatch_id}.`
          : `The coordinator confirmed that dispatch ${proposal.dispatch_id} has no passable route.`,
      [...new Set([Number(proposal.unit_id), ...(replacementUnit ? [Number(replacementUnit.unit_id)] : [])])],
    ])
    await client.query('COMMIT')
    res.json({
      proposal: { proposal_id: proposal.proposal_id, status: 'Confirmed' },
      route: routeRows[0],
    })
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}))




app.get('/api/dispatches/recommendations', requireDatabase, requireStaff('Coordinator'), asyncRoute(async (_req, res) => {
  const [unitResult, incidentResult, network] = await Promise.all([
    pool.query(
      "SELECT unit_id, current_node_id, capacity, status FROM rescue_unit WHERE status = 'Available' ORDER BY unit_id"
    ),
    pool.query(
      "SELECT incident_id, location_node_id, people_affected, urgency_level, status FROM incident WHERE status = 'Pending' AND verification_status = 'Verified' ORDER BY incident_id"
    ),
    loadRoadNetwork(pool),
  ]);

  // Normalize database rows for the assignment optimizer.
  const optimizerData = {
    edges: network.edges.map(edge => ({
      edge_id: Number(edge.edge_id),
      from_node_id: Number(edge.from_node_id),
      to_node_id: Number(edge.to_node_id),
      distance_km: edge.distance_km == null
        ? null
        : Number(edge.distance_km),
      travel_time_minutes: edge.travel_time_minutes == null
        ? null
        : Number(edge.travel_time_minutes),
      is_passable: edge.is_passable,
    })),

    units: unitResult.rows.map(unit => ({
      unit_id: Number(unit.unit_id),
      current_node_id: Number(unit.current_node_id),
      capacity: Number(unit.capacity),
      status: unit.status,
    })),

    incidents: incidentResult.rows.map(incident => ({
      incident_id: Number(incident.incident_id),
      location_node_id: Number(incident.location_node_id),
      affected_residents: Number(incident.people_affected),
      urgency_level: incident.urgency_level,
      status: incident.status,
    })),
  };

  const result = recommendAssignments({
    units: optimizerData.units,
    incidents: optimizerData.incidents,
    nodes: network.nodes,
    edges: optimizerData.edges,
  })
  res.json(result)
}));




app.post('/api/dispatches', requireDatabase, requireStaff('Coordinator'), asyncRoute(async (req, res) => {
  const { unit_id, incident_id } = req.body
  if (![unit_id, incident_id].every(positiveId)) {
    return res.status(400).json({ message: 'unit_id and incident_id must be positive integers' })
  }

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const { rows: units } = await client.query('SELECT current_node_id, capacity, status FROM rescue_unit WHERE unit_id = $1 FOR UPDATE', [Number(unit_id)])
    const { rows: incidents } = await client.query('SELECT location_node_id, people_affected, status, verification_status FROM incident WHERE incident_id = $1 FOR UPDATE', [Number(incident_id)])

    if (!units.length || !incidents.length) {
      await client.query('ROLLBACK')
      return res.status(404).json({ message: !units.length ? 'Rescue unit not found' : 'Incident not found' })
    }

    if (units[0].status !== 'Available' || incidents[0].status !== 'Pending' || incidents[0].verification_status !== 'Verified') {
      await client.query('ROLLBACK')
      return res.status(409).json({ message: 'The incident must be verified and pending, and the unit must be available.' })
    }
    if (Number(units[0].capacity) < Number(incidents[0].people_affected)) {
      await client.query('ROLLBACK')
      return res.status(409).json({ message: 'The unit capacity is too small for the affected residents.' })
    }

    const network = await loadRoadNetwork(client)
    const path = shortestPath(network.graph, units[0].current_node_id, incidents[0].location_node_id)
    if (!path) {
      await client.query('ROLLBACK')
      return res.status(409).json({ message: 'No passable road path exists between the unit and incident nodes' })
    }

    const { rows: dispatchRows } = await client.query(
      'INSERT INTO dispatch (unit_id, incident_id, assigned_by, status) VALUES ($1, $2, $3, $4) RETURNING dispatch_id, unit_id, incident_id, assigned_by, status',
      [Number(unit_id), Number(incident_id), req.staffUser.user_id, 'Assigned'],
    )
    const { rows: routeRows } = await client.query(
      'INSERT INTO route (dispatch_id, total_distance, node_ids, edge_ids, status) VALUES ($1, $2, $3, $4, $5) RETURNING route_id, dispatch_id, total_distance, node_ids, edge_ids, status',
      [dispatchRows[0].dispatch_id, path.distanceKm, JSON.stringify(path.nodeIds), JSON.stringify(path.edgeIds), 'Active'],
    )

    await client.query('UPDATE rescue_unit SET status = $1 WHERE unit_id = $2', ['Assigned', Number(unit_id)])
    await client.query('UPDATE incident SET status = $1 WHERE incident_id = $2', ['Assigned', Number(incident_id)])
    await createLog(client, req.staffUser.user_id, `Created dispatch ${dispatchRows[0].dispatch_id}`)
    await client.query(`
      INSERT INTO staff_notification (user_id, incident_id, title, message)
      SELECT user_id, $1, 'New dispatch assigned', 'A verified report has been assigned to a rescue unit.'
      FROM users
      WHERE is_active = TRUE AND (
        role = 'Super Administrator'
        OR user_id = (SELECT user_id FROM users WHERE unit_id = $2 AND role = 'Dispatcher' AND is_active = TRUE LIMIT 1)
      )
    `, [Number(incident_id), Number(unit_id)])
    await client.query('COMMIT')

    res.status(201).json({ dispatch: { ...dispatchRows[0], route: routeRows[0], status: 'Assigned' } })
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}))

app.patch('/api/dispatches/:id/status', requireDatabase, requireStaff('Dispatcher'), asyncRoute(async (req, res) => {
  if (!positiveId(req.params.id)) return res.status(400).json({ message: 'Dispatch ID must be a positive integer.' })
  if (req.staffUser.role === 'Dispatcher' && !req.staffUser.unit_id) {
    return res.status(403).json({ message: 'This Dispatcher account is not assigned to a rescue unit.' })
  }
  const { status } = req.body
  if (!['En route', 'Completed'].includes(status)) {
    return res.status(400).json({ message: 'Dispatch status must be En route or Completed.' })
  }
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const { rows } = await client.query(`
      SELECT d.dispatch_id, d.unit_id, d.incident_id, d.status AS dispatch_status,
        i.status AS incident_status, latest_route.status AS route_status,
        u.status AS unit_status
      FROM dispatch d
      JOIN incident i ON i.incident_id = d.incident_id
      JOIN rescue_unit u ON u.unit_id = d.unit_id
      LEFT JOIN LATERAL (
        SELECT status
        FROM route
        WHERE dispatch_id = d.dispatch_id
        ORDER BY route_id DESC
        LIMIT 1
      ) latest_route ON TRUE
      WHERE d.dispatch_id = $1 AND ($2::integer IS NULL OR d.unit_id = $2)
      FOR UPDATE OF d, i, u
    `, [Number(req.params.id), req.staffUser.role === 'Dispatcher' ? req.staffUser.unit_id : null])
    if (!rows.length) {
      await client.query('ROLLBACK')
      return res.status(404).json({ message: 'Assigned dispatch not found.' })
    }
    const dispatch = rows[0]
    if (dispatch.unit_status === 'Unavailable') {
      await client.query('ROLLBACK')
      return res.status(409).json({ message: 'This unit is unavailable. Contact the coordinator to review or confirm a replacement before updating the dispatch.' })
    }
    if (dispatch.route_status === 'Unreachable') {
      await client.query('ROLLBACK')
      return res.status(409).json({ message: 'This dispatch has no confirmed passable route. Contact the coordinator before updating its status.' })
    }
    if ((status === 'En route' && dispatch.dispatch_status !== 'Assigned') ||
      (status === 'Completed' && dispatch.dispatch_status !== 'En route')) {
      await client.query('ROLLBACK')
      return res.status(409).json({ message: 'Dispatch updates must follow Assigned → En route → Completed.' })
    }

    await client.query('UPDATE dispatch SET status = $1 WHERE dispatch_id = $2', [status, dispatch.dispatch_id])
    await client.query(
      'UPDATE incident SET status = $1, updated_at = NOW() WHERE incident_id = $2',
      [status === 'En route' ? 'In Progress' : 'Resolved', dispatch.incident_id],
    )
    await client.query(
      'UPDATE route SET status = $1 WHERE dispatch_id = $2 AND route_id = (SELECT MAX(route_id) FROM route WHERE dispatch_id = $2)',
      [status === 'Completed' ? 'Completed' : 'Active', dispatch.dispatch_id],
    )
    if (status === 'Completed') {
      await client.query('UPDATE rescue_unit SET status = $1 WHERE unit_id = $2', ['Available', dispatch.unit_id])
      await client.query(
        'UPDATE rescue_unit SET current_node_id = (SELECT location_node_id FROM incident WHERE incident_id = $1) WHERE unit_id = $2',
        [dispatch.incident_id, dispatch.unit_id],
      )
    } else {
      await client.query('UPDATE rescue_unit SET status = $1 WHERE unit_id = $2', ['En route', dispatch.unit_id])
    }
    await createLog(client, req.staffUser.user_id, `Updated dispatch ${dispatch.dispatch_id} to ${status}`)
    await client.query(`
      INSERT INTO staff_notification (user_id, incident_id, title, message)
      SELECT user_id, $1, $2, $3
      FROM users
      WHERE role IN ('Coordinator', 'Super Administrator') AND is_active = TRUE
    `, [
      dispatch.incident_id,
      status === 'Completed' ? 'Dispatch completed' : 'Unit en route',
      `Dispatch ${dispatch.dispatch_id} is now ${status}.`,
    ])
    await client.query('COMMIT')
    res.json({ dispatch: { dispatch_id: dispatch.dispatch_id, status } })
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}))

app.get('/api/logs', requireDatabase, requireStaff('Administrator'), asyncRoute(async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT l.log_id, l.user_id, u.full_name AS user_name, u.role, l.action_type,
      l.created_at
     FROM system_log l
     LEFT JOIN users u ON u.user_id = l.user_id
     ORDER BY l.log_id DESC
     LIMIT 100`,
  )
  res.json({ logs: rows })
}))

app.get("/api/optimizer-test", async (req, res) => {
    try {
        const sampleData = {
            edges: [
                {
                    from_node_id: 1,
                    to_node_id: 2,
                    distance_km: 2.0,
                    travel_time_minutes: 4,
                    is_passable: true
                },
                {
                    from_node_id: 2,
                    to_node_id: 3,
                    distance_km: 1.5,
                    travel_time_minutes: 3,
                    is_passable: true
                },
                {
                    from_node_id: 3,
                    to_node_id: 2,
                    distance_km: 1.5,
                    travel_time_minutes: 3,
                    is_passable: true
                },
                {
                    from_node_id: 2,
                    to_node_id: 1,
                    distance_km: 2.0,
                    travel_time_minutes: 4,
                    is_passable: true
                },
                {
                    from_node_id: 1,
                    to_node_id: 3,
                    distance_km: 5.0,
                    
                    is_passable: true
                }
            ],

            units: [
                {
                    unit_id: 101,
                    current_node_id: 1,
                    capacity: 10,
                    status: "Available"
                },
                {
                    unit_id: 102,
                    current_node_id: 3,
                    capacity: 5,
                    status: "Available"
                }
            ],

            incidents: [
                {
                    incident_id: 201,
                    location_node_id: 3,
                    affected_residents: 8,
                    status: "Pending"
                },
                {
                    incident_id: 202,
                    location_node_id: 2,
                    affected_residents: 4,
                    status: "Pending"
                },
                {
                    incident_id: 203,
                    location_node_id: 1,
                    affected_residents: 20,
                    status: "Pending"
                }
            ]
        };

        const response = await axios.post(
            "http://127.0.0.1:5001/optimize",
            sampleData,
            { timeout: 10000 }
        );

        res.json({
            message: "Node.js successfully called the Python optimizer.",
            optimization: response.data
        });
    } catch (error) {
        console.error(
            "Optimizer request failed:",
            error.response?.data || error.message
        );

        res.status(502).json({
            error: "Could not get a result from the Python optimizer."
        });
    }
});



const frontendBuildPath = path.join(__dirname, 'public')
if (fs.existsSync(path.join(frontendBuildPath, 'index.html'))) {
  app.use(express.static(frontendBuildPath, { index: 'index.html' }))
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path === '/api' || req.path.startsWith('/api/')) return next()
    return res.sendFile(path.join(frontendBuildPath, 'index.html'))
  })
}

app.use((error, _req, res, _next) => {
  console.error(error)
  if (error.code === 'MISSING_EDGE_WEIGHTS') return res.status(503).json({ message: error.message })
  if (error.code === '23503') return res.status(400).json({ message: 'A referenced user, unit, incident, or node does not exist' })
  if (error.code === '23505') return res.status(409).json({ message: 'That record already exists' })
  if (error.code === '42P01' || error.code === '42703') {
    return res.status(500).json({ message: 'Database schema does not match the ERD expected by this API' })
  }
  res.status(500).json({ message: 'Internal server error' })
})

app.use((_req, res) => res.status(404).json({ message: 'API route not found' }))






const startServer = async () => {
  if (hasDatabaseConfig) {
    await pool.query('SELECT 1')
    app.listen(PORT, HOST, () => console.log(`Flood dispatch API listening on ${HOST}:${PORT}`))
    return
  }

  app.listen(PORT, HOST, () => {
    console.log(`Flood dispatch API listening on ${HOST}:${PORT} without a configured database`)
  })
}

startServer().catch((error) => {
  console.error(`Unable to start backend: ${error.message}`)
  process.exit(1)
})

process.on('SIGINT', async () => {
  await pool.end()
  process.exit(0)
})

process.on('SIGTERM', async () => {
  await pool.end()
  process.exit(0)
})
