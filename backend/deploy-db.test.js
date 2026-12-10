const test = require('node:test')
const assert = require('node:assert/strict')
const { getDatabaseUrl } = require('./deploy-db')

test('hosted database URL enforces configured TLS', () => {
  const url = getDatabaseUrl('postgresql://user:pass@db.example.org:5432/app', 'require')
  assert.equal(url.searchParams.get('sslmode'), 'require')
})

test('hosted database URL preserves TLS and rejects plaintext connections', () => {
  assert.equal(
    getDatabaseUrl('postgresql://user:pass@db.example.org/app?sslmode=verify-full', '').searchParams.get('sslmode'),
    'verify-full',
  )
  assert.throws(
    () => getDatabaseUrl('postgresql://user:pass@db.example.org/app', ''),
    /requires PostgreSQL TLS/,
  )
})

test('configured TLS mode overrides an insecure URL setting', () => {
  const url = getDatabaseUrl('postgresql://user:pass@db.example.org/app?sslmode=disable', 'require')
  assert.equal(url.searchParams.get('sslmode'), 'require')
})
