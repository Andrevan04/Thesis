const API_URL = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '')
const apiCredentials = API_URL.startsWith('/') ? 'same-origin' : 'include'

const request = async (path, options = {}) => {
  const response = await fetch(`${API_URL}/public${path}`, {
    ...options,
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
    credentials: apiCredentials,
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.message || `Request failed: ${response.status}`)
  return body
}

export const submitResidentReport = (report) => request('/reports', {
  method: 'POST',
  body: JSON.stringify(report),
})

export const lookupResidentReport = (trackingCode) => request('/reports/lookup', {
  method: 'POST',
  body: JSON.stringify({ tracking_code: trackingCode }),
})
