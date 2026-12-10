const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const { Pool } = require('pg')

const migrationDirectory = path.join(__dirname, 'migrations')
const databaseArchive = path.join(__dirname, 'backend.sql')
const migrationLockId = 1948362211
const supportedSslModes = ['require', 'verify-ca', 'verify-full']

const getDatabaseUrl = (value, sslMode) => {
  if (!value) throw new Error('DATABASE_URL is required to initialize the hosted database.')
  const url = new URL(value)
  if (sslMode && supportedSslModes.includes(sslMode)) {
    url.searchParams.set('sslmode', sslMode)
  }
  if (!supportedSslModes.includes(url.searchParams.get('sslmode'))) {
    throw new Error('Database initialization requires PostgreSQL TLS; set PGSSLMODE=require.')
  }
  return url
}

const restoreBaseSchema = (url) => {
  if (!fs.existsSync(databaseArchive)) {
    throw new Error(`The base database archive is missing: ${databaseArchive}`)
  }
  const result = spawnSync('pg_restore', [
    '--exit-on-error',
    '--no-owner',
    '--no-privileges',
    '--host', url.hostname,
    '--port', url.port || '5432',
    '--username', decodeURIComponent(url.username),
    '--dbname', decodeURIComponent(url.pathname.slice(1)),
    databaseArchive,
  ], {
    cwd: __dirname,
    encoding: 'utf8',
    env: {
      ...process.env,
      PGPASSWORD: decodeURIComponent(url.password),
      PGSSLMODE: url.searchParams.get('sslmode'),
    },
  })

  if (result.error) {
    throw new Error(`Could not run pg_restore: ${result.error.message}`)
  }
  if (result.status !== 0) {
    throw new Error(`Base schema restore failed: ${(result.stderr || '').trim()}`)
  }
}

const initializeDatabase = async () => {
  if (process.env.NODE_ENV !== 'production') {
    throw new Error('Hosted database initialization is restricted to production mode.')
  }

  const databaseUrl = getDatabaseUrl(process.env.DATABASE_URL, process.env.PGSSLMODE)
  const pool = new Pool({ connectionString: databaseUrl.toString() })
  let client

  try {
    client = await pool.connect()
    await client.query('SELECT pg_advisory_lock($1)', [migrationLockId])
    const { rows } = await client.query("SELECT to_regclass('public.incident') AS incident_table")
    if (!rows[0].incident_table) {
      console.log('Restoring the empty base schema.')
      restoreBaseSchema(databaseUrl)
    }

    const migrations = fs.readdirSync(migrationDirectory)
      .filter((name) => /^\d+_.+\.sql$/.test(name))
      .sort()
    for (const migration of migrations) {
      const sql = fs.readFileSync(path.join(migrationDirectory, migration), 'utf8')
      await client.query(sql)
      console.log(`Applied ${migration}`)
    }

    const { rows: recordCounts } = await client.query(`
      SELECT
        (SELECT count(*) FROM incident) AS incidents,
        (SELECT count(*) FROM rescue_unit) AS units,
        (SELECT count(*) FROM road_node) AS nodes,
        (SELECT count(*) FROM road_edge) AS edges
    `)
    if (!Object.values(recordCounts[0]).some((count) => Number(count) > 0)) {
      console.log('The database schema is ready and contains no operational records.')
    }
  } finally {
    try {
      if (client) await client.query('SELECT pg_advisory_unlock($1)', [migrationLockId])
    } finally {
      if (client) client.release()
      await pool.end()
    }
  }
}

if (require.main === module) {
  initializeDatabase().catch((error) => {
    console.error(`Hosted database initialization failed: ${error.message}`)
    process.exitCode = 1
  })
}

module.exports = { getDatabaseUrl }
