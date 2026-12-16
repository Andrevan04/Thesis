const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const { Client } = require('pg')
const dotenv = require('dotenv')

dotenv.config({ path: ['.env.local', '.env'] })

const databaseName = process.env.DB_NAME || 'thesis_local'
const host = process.env.DB_HOST
const port = Number(process.env.DB_PORT || 5432)
const username = process.env.DB_USER
const password = process.env.DB_PASSWORD
const localHosts = new Set(['localhost', '127.0.0.1', '::1'])

const requireLocalConfiguration = () => {
  if (!localHosts.has(host)) {
    throw new Error('Local database setup only runs against localhost, 127.0.0.1, or ::1.')
  }
  if (!/^[a-zA-Z0-9_]+$/.test(databaseName) || databaseName === 'postgres') {
    throw new Error('DB_NAME must be a simple name other than postgres.')
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('DB_PORT must be a valid TCP port.')
  }
  if (!username || !password || password === 'CHANGE_ME') {
    throw new Error('Set DB_USER and your local PostgreSQL DB_PASSWORD in .env.local first.')
  }
}

const runRestore = (targetDatabase) => {
  const archivePath = path.join(__dirname, 'backend.sql')
  if (!fs.existsSync(archivePath)) {
    throw new Error(`Database archive not found: ${archivePath}`)
  }

  const configuredRestorePath = process.env.PG_RESTORE_PATH
  const defaultRestorePath = 'C:\\Program Files\\PostgreSQL\\18\\bin\\pg_restore.exe'
  const restoreCommand = configuredRestorePath
    || (fs.existsSync(defaultRestorePath) ? defaultRestorePath : 'pg_restore')
  const result = spawnSync(restoreCommand, [
    '--no-owner',
    '--no-privileges',
    '--dbname',
    targetDatabase,
    '--host',
    host,
    '--port',
    String(port),
    '--username',
    username,
    archivePath,
  ], {
    cwd: __dirname,
    encoding: 'utf8',
    env: { ...process.env, PGPASSWORD: password },
  })

  if (result.error) {
    throw new Error(`Could not run pg_restore: ${result.error.message}`)
  }
  if (result.status !== 0) {
    throw new Error(`pg_restore failed: ${(result.stderr || '').trim()}`)
  }
}

const setupDatabase = async () => {
  requireLocalConfiguration()

  const adminClient = new Client({
    host,
    port,
    user: username,
    password,
    database: 'postgres',
  })

  await adminClient.connect()
  try {
    const { rows } = await adminClient.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      [databaseName],
    )
    if (!rows.length) {
      await adminClient.query(`CREATE DATABASE "${databaseName}"`)
    }
  } finally {
    await adminClient.end()
  }

  const schemaClient = new Client({
    host,
    port,
    user: username,
    password,
    database: databaseName,
  })
  await schemaClient.connect()
  let hasSchema
  try {
    const { rows } = await schemaClient.query(
      "SELECT to_regclass('public.incident') AS incident_table",
    )
    hasSchema = Boolean(rows[0].incident_table)
  } finally {
    await schemaClient.end()
  }

  if (!hasSchema) runRestore(databaseName)

  const migrationClient = new Client({
    host,
    port,
    user: username,
    password,
    database: databaseName,
  })
  await migrationClient.connect()
  try {
    const migrationDirectory = path.join(__dirname, 'migrations')
    const migrations = fs.readdirSync(migrationDirectory)
      .filter((name) => /^\d+_.+\.sql$/.test(name))
      .sort()

    for (const migration of migrations) {
      const sql = fs.readFileSync(path.join(migrationDirectory, migration), 'utf8')
      await migrationClient.query(sql)
      console.log(`Applied ${migration}`)
    }
    const { rows: dataRows } = await migrationClient.query(`
      SELECT
        (SELECT count(*) FROM dispatch) AS dispatches,
        (SELECT count(*) FROM incident) AS incidents,
        (SELECT count(*) FROM rescue_unit) AS units,
        (SELECT count(*) FROM road_edge) AS edges,
        (SELECT count(*) FROM road_node) AS nodes,
        (SELECT count(*) FROM route) AS routes,
        (SELECT count(*) FROM system_log) AS logs,
        (SELECT count(*) FROM users) AS users
    `)
    if (!Object.values(dataRows[0]).some((count) => Number(count) > 0)) {
      console.log('The database has no application records; import verified Bulihan data before testing dashboard workflows.')
    }
  } finally {
    await migrationClient.end()
  }

  console.log(`Local database "${databaseName}" is ready.`)
}

setupDatabase().catch((error) => {
  console.error(`Local database setup failed: ${error.message}`)
  process.exitCode = 1
})
