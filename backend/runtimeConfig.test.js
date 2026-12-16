const test = require('node:test')
const assert = require('node:assert/strict')
const { getFrontendOrigins, parseOrigins, validateRuntimeConfig } = require('./runtimeConfig')

test('parseOrigins accepts unique exact http and https origins', () => {
  assert.deepEqual(
    parseOrigins('https://dispatch.example.org, https://staff.example.org,https://dispatch.example.org'),
    ['https://dispatch.example.org', 'https://staff.example.org'],
  )
})

test('parseOrigins rejects paths and non-http schemes', () => {
  assert.throws(() => parseOrigins('https://dispatch.example.org/path'), /exact http\(s\) origins/)
  assert.throws(() => parseOrigins('file://dispatch.example.org'), /exact http\(s\) origins/)
})

test('development uses local origins when none are configured', () => {
  assert.deepEqual(getFrontendOrigins({ frontendOrigin: '', nodeEnv: 'development' }), [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
  ])
})

test('production can use the hosting platform HTTPS origin when no explicit origin is set', () => {
  assert.deepEqual(
    getFrontendOrigins({
      frontendOrigin: '',
      externalUrl: 'https://bulihan-response.onrender.com',
      nodeEnv: 'production',
    }),
    ['https://bulihan-response.onrender.com'],
  )
})

test('production rejects an invalid hosting platform URL', () => {
  assert.throws(
    () => getFrontendOrigins({ frontendOrigin: '', externalUrl: 'not a URL', nodeEnv: 'production' }),
    /Invalid URL/,
  )
})

test('production requires an explicit frontend origin and database', () => {
  assert.throws(() => getFrontendOrigins({ frontendOrigin: '', nodeEnv: 'production' }), /FRONTEND_ORIGIN/)
  assert.throws(
    () => getFrontendOrigins({ frontendOrigin: 'http://dispatch.example.org', nodeEnv: 'production' }),
    /must use HTTPS/,
  )
  assert.throws(
    () => validateRuntimeConfig({ nodeEnv: 'production', hasDatabaseConfig: false, frontendOrigins: ['https://dispatch.example.org'] }),
    /Database configuration/,
  )
  assert.throws(
    () => validateRuntimeConfig({
      nodeEnv: 'production',
      hasDatabaseConfig: true,
      hasDatabaseTlsConfig: false,
      frontendOrigins: ['https://dispatch.example.org'],
    }),
    /TLS configuration/,
  )
})
