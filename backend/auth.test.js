const test = require('node:test')
const assert = require('node:assert/strict')
const { createToken, hashPassword, hashToken, verifyPassword, hasStaffAccess } = require('./auth')

test('password hashes verify only the original password', async () => {
  const passwordHash = await hashPassword('a long test password')

  assert.notEqual(passwordHash, 'a long test password')
  assert.equal(await verifyPassword('a long test password', passwordHash), true)
  assert.equal(await verifyPassword('another password', passwordHash), false)
})

test('session tokens are unpredictable and stored as one-way hashes', () => {
  const first = createToken()
  const second = createToken()

  assert.notEqual(first, second)
  assert.notEqual(hashToken(first), first)
  assert.equal(hashToken(first), hashToken(first))
})

test('Super Administrator passes role checks while regular Administrator remains scoped', () => {
  assert.equal(hasStaffAccess('Super Administrator', ['Dispatcher']), true)
  assert.equal(hasStaffAccess('Administrator', ['Dispatcher']), false)
  assert.equal(hasStaffAccess('Coordinator', ['Coordinator']), true)
})
