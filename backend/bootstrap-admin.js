const dotenv = require('dotenv')
const fs = require('node:fs')
const path = require('node:path')
const { Client } = require('pg')
const { hashPassword } = require('./auth')

dotenv.config({ path: ['.env.local', '.env'] })

const role = process.argv.includes('--super-admin') ? 'Super Administrator' : 'Administrator'
const roleLabel = role === 'Super Administrator' ? 'Super Administrator' : 'Administrator'
const allowRemote = process.argv.includes('--allow-remote')

const readLine = (prompt) => new Promise((resolve, reject) => {
  if (!process.stdin.isTTY) {
    reject(new Error('Run this command in an interactive terminal.'))
    return
  }

  process.stdout.write(prompt)
  process.stdin.setEncoding('utf8')
  process.stdin.setRawMode(true)
  process.stdin.resume()
  let value = ''
  const onData = (chunk) => {
    for (const character of chunk) {
      if (character === '\u0003') {
        process.stdin.removeListener('data', onData)
        process.stdin.setRawMode(false)
        process.stdin.pause()
        process.stdout.write('\n')
        reject(new Error('Account setup cancelled.'))
        return
      }
      if (character === '\r' || character === '\n') {
        process.stdin.removeListener('data', onData)
        process.stdin.setRawMode(false)
        process.stdin.pause()
        process.stdout.write('\n')
        resolve(value)
        return
      }
      if (character === '\u0008' || character === '\u007f') {
        if (value) {
          value = value.slice(0, -1)
          process.stdout.write('\b \b')
        }
        continue
      }
      if (character >= ' ') {
        value += character
        process.stdout.write('*')
      }
    }
  }
  process.stdin.on('data', onData)
})

const bootstrapAdmin = async () => {
  let clientOptions
  if (process.env.DATABASE_URL) {
    if (!allowRemote) {
      throw new Error('Remote account bootstrap requires the explicit --allow-remote flag.')
    }
    const databaseUrl = new URL(process.env.DATABASE_URL)
    const sslMode = process.env.PGSSLMODE || databaseUrl.searchParams.get('sslmode')
    if (!['require', 'verify-ca', 'verify-full'].includes(sslMode)) {
      throw new Error('Remote account bootstrap requires PostgreSQL TLS; set PGSSLMODE=require.')
    }
    if (process.env.PGSSLMODE) databaseUrl.searchParams.set('sslmode', process.env.PGSSLMODE)
    clientOptions = { connectionString: databaseUrl.toString() }
    const caPath = process.env.PGSSLROOTCERT || process.env.DB_SSL_CA
    if (caPath) {
      databaseUrl.searchParams.delete('sslmode')
      clientOptions.connectionString = databaseUrl.toString()
      clientOptions.ssl = {
        ca: fs.readFileSync(path.resolve(caPath), 'utf8'),
        rejectUnauthorized: true,
      }
    }
  } else {
    const host = process.env.DB_HOST
    if (!['localhost', '127.0.0.1', '::1'].includes(host)) {
      throw new Error('Account bootstrap is limited to a localhost database unless DATABASE_URL and --allow-remote are used.')
    }
    clientOptions = {
      host,
      port: Number(process.env.DB_PORT || 5432),
      database: process.env.DB_NAME,
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
    }
  }

  const fullName = (await readLine(`${roleLabel} full name: `)).trim()
  const username = (await readLine(`${roleLabel} username: `)).trim().toLowerCase()
  const password = await readLine('Password (minimum 12 characters): ')
  const confirmation = await readLine('Confirm password: ')

  if (!fullName || fullName.length > 120) throw new Error('Enter a full name of at most 120 characters.')
  if (!/^[a-z0-9._-]{3,64}$/.test(username)) throw new Error('Username must be 3–64 letters, numbers, dots, underscores, or hyphens.')
  if (password.length < 12) throw new Error('Password must be at least 12 characters.')
  if (password !== confirmation) throw new Error('Passwords do not match.')

  const client = new Client(clientOptions)

  await client.connect()
  try {
    const { rows } = await client.query(
      'SELECT 1 FROM users WHERE role = $1 AND is_active = TRUE AND password_hash IS NOT NULL LIMIT 1',
      [role],
    )
    if (rows.length) throw new Error(`An active ${roleLabel} already exists.`)

    const passwordHash = await hashPassword(password)
    const { rows: admins } = await client.query(
      `INSERT INTO users (full_name, username, password_hash, role, is_active)
       VALUES ($1, $2, $3, $4, TRUE)
       RETURNING user_id`,
      [fullName, username, passwordHash, role],
    )
    await client.query(
      'INSERT INTO system_log (user_id, action_type) VALUES ($1, $2)',
      [admins[0].user_id, `Created initial ${roleLabel} account`],
    )
    console.log(`${roleLabel} account "${username}" created. Keep its credentials private.`)
  } finally {
    await client.end()
  }
}

bootstrapAdmin().catch((error) => {
  console.error(`Account bootstrap failed: ${error.message}`)
  process.exitCode = 1
})
