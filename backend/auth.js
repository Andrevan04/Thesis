const crypto = require('node:crypto')
const { promisify } = require('node:util')

const scrypt = promisify(crypto.scrypt)
const passwordKeyLength = 64

const hashPassword = async (password) => {
  const salt = crypto.randomBytes(16)
  const derivedKey = await scrypt(password, salt, passwordKeyLength)
  return `scrypt$${salt.toString('base64url')}$${derivedKey.toString('base64url')}`
}

const verifyPassword = async (password, passwordHash) => {
  if (typeof passwordHash !== 'string') return false
  const [algorithm, encodedSalt, encodedKey] = passwordHash.split('$')
  if (algorithm !== 'scrypt' || !encodedSalt || !encodedKey) return false

  const salt = Buffer.from(encodedSalt, 'base64url')
  const expectedKey = Buffer.from(encodedKey, 'base64url')
  if (salt.length !== 16 || expectedKey.length !== passwordKeyLength) return false

  const actualKey = await scrypt(password, salt, passwordKeyLength)
  return crypto.timingSafeEqual(actualKey, expectedKey)
}

const createToken = () => crypto.randomBytes(32).toString('base64url')
const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex')
const hasStaffAccess = (userRole, allowedRoles) => (
  userRole === 'Super Administrator' || !allowedRoles.length || allowedRoles.includes(userRole)
)

module.exports = { createToken, hashPassword, hashToken, verifyPassword, hasStaffAccess }
