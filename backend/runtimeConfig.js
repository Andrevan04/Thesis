const localDevelopmentOrigins = ['http://localhost:5173', 'http://127.0.0.1:5173']

const parseOrigins = (value) => {
  if (typeof value !== 'string' || !value.trim()) return []

  return [...new Set(value.split(',').map((entry) => {
    const origin = entry.trim()
    let parsed
    try {
      parsed = new URL(origin)
    } catch {
      throw new Error(`Invalid frontend origin: ${origin}`)
    }

    if (!['http:', 'https:'].includes(parsed.protocol) ||
      parsed.origin !== origin || parsed.username || parsed.password) {
      throw new Error(`Frontend origins must be exact http(s) origins without paths: ${origin}`)
    }
    return parsed.origin
  }))]
}

const getFrontendOrigins = ({ frontendOrigin, externalUrl, nodeEnv }) => {
  const externalOrigin = externalUrl ? new URL(externalUrl).origin : ''
  const configuredOrigins = parseOrigins(frontendOrigin || externalOrigin)
  if (configuredOrigins.length) {
    if (nodeEnv === 'production' && configuredOrigins.some((origin) => !origin.startsWith('https://'))) {
      throw new Error('Production frontend origins must use HTTPS.')
    }
    return configuredOrigins
  }
  if (nodeEnv === 'production') {
    throw new Error('FRONTEND_ORIGIN or a supported hosting platform URL must be set in production.')
  }
  return localDevelopmentOrigins
}

const validateRuntimeConfig = ({ nodeEnv, hasDatabaseConfig, hasDatabaseTlsConfig, frontendOrigins }) => {
  if (nodeEnv === 'production' && !hasDatabaseConfig) {
    throw new Error('Database configuration is required in production.')
  }
  if (nodeEnv === 'production' && !hasDatabaseTlsConfig) {
    throw new Error('TLS configuration is required for the production database connection.')
  }
  if (nodeEnv === 'production' && !frontendOrigins.length) {
    throw new Error('At least one exact FRONTEND_ORIGIN is required in production.')
  }
}

module.exports = { getFrontendOrigins, parseOrigins, validateRuntimeConfig }
