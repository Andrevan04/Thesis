import { getDemoRouteFixtures } from './demoRouteFixtures'
import { recommendDemoAssignments } from './demoDispatchAssignment'
import { normalizeRoadGeometry } from './roadGeometry'
import { findRoadPath } from './routeOptimization'
import { demoBarangayLocations } from './data/barangays'
import { bulihanMainRoadDemoEdges, bulihanMainRoadDemoNodes } from './data/bulihanMainRoadDemo'

export const API_URL = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '')
const apiCredentials = API_URL.startsWith('/') ? 'same-origin' : 'include'
const DEFAULT_USER_ID = Number(import.meta.env.VITE_USER_ID || 1)
const prioritiesForEvaluation = ['Critical', 'High', 'Medium', 'Low']
<<<<<<< HEAD
const USE_DEMO_DATA = import.meta.env.VITE_DEMO_MODE !== 'true'
=======
const USE_DEMO_DATA = import.meta.env.VITE_DEMO_MODE === 'true'
>>>>>>> 2d0d079ecee48ae203fcbfaaf0a5b4f3b74ca029
const DEMO_STORAGE_KEY = 'flood-dispatch-demo-data'
const INCIDENT_BARANGAY_KEY = 'flood-dispatch-incident-barangays'
const INCIDENT_COORDINATE_KEY = 'flood-dispatch-incident-coordinates'
const BARANGAY_COORDINATE_KEY = 'flood-dispatch-barangay-coordinates'
let demoMode = false
const roadGeometryCache = new Map()

const createDemoData = () => ({
  nodes: bulihanMainRoadDemoNodes,
  incidents: [
    { incident_id: 1, reported_by: 1, location_node_id: 3, location_latitude: 14.8602915, location_longitude: 120.8058053, people_affected: 8, barangay: 'Bulihan', urgency_level: 'High', status: 'Pending' },
    { incident_id: 2, reported_by: 2, location_node_id: 4, location_latitude: 14.8609921, location_longitude: 120.8058679, people_affected: 6, barangay: 'Bulihan', urgency_level: 'Critical', status: 'Assigned' },
    { incident_id: 3, reported_by: 1, location_node_id: 5, location_latitude: 14.8618135, location_longitude: 120.8067873, people_affected: 5, barangay: 'Bulihan', urgency_level: 'Medium', status: 'Pending' },
    { incident_id: 4, reported_by: 2, location_node_id: 2, location_latitude: 14.8589653, location_longitude: 120.8009301, people_affected: 2, barangay: 'Bulihan', urgency_level: 'Low', status: 'Resolved' },
  ],
  units: [
    { unit_id: 1, name: 'Rescue Unit 1', type: 'Ambulance', current_node_id: 1, capacity: 10, status: 'Available' },
    { unit_id: 2, name: 'Rescue Unit 2', type: 'Rescue boat', current_node_id: 5, capacity: 8, status: 'Deployed' },
    { unit_id: 3, name: 'Rescue Unit 3', type: 'Rescue truck', current_node_id: 2, capacity: 6, status: 'Available' },
    { unit_id: 4, name: 'Rescue Unit 4', type: 'Rescue boat', current_node_id: 4, capacity: 12, status: 'Available' },
  ],
  edges: bulihanMainRoadDemoEdges,
  dispatches: [
    { dispatch_id: 1, unit_id: 2, incident_id: 2, assigned_by: 2, status: 'Assigned', route: { total_distance: 4.5206, node_ids: [5, 4], edge_ids: [5] } },
  ],
  roadReports: [],
  routeProposals: [],
  logs: [
    { log_id: 3, user_id: 2, action_type: 'Assigned rescue unit to incident', time: '10:42 AM' },
    { log_id: 2, user_id: 1, action_type: 'Updated road edge 3 passability to false', time: '10:18 AM' },
    { log_id: 1, user_id: 1, action_type: 'Reported incident on Sampaguita Street', time: '09:56 AM' },
  ],
  notifications: [
    { notification_id: 3, title: 'Critical incident assigned', message: 'Unit 2 is responding in Bulihan.', time: '10:42 AM', read: false },
    { notification_id: 2, title: 'Road marked impassable', message: 'Road edge 3 is closed to dispatch routes.', time: '10:18 AM', read: false },
    { notification_id: 1, title: 'New incident reported', message: 'A High urgency incident was reported in Bulihan.', time: '09:56 AM', read: true },
  ],
})

const normalizeLegacyBarangayNames = (value) => [
  'Santo Rosario (Poblacion)',
  'San Vicente (Poblacion)',
  'Pamarawan',
  'Guinhawa',
  'Catmon',
  'Mojon',
  'Tikay',
  'Dakila',
  'Atlag',
  'Bangkal',
].reduce((text, barangay) => text.replaceAll(barangay, 'Bulihan'), String(value || ''))

const readDemoData = () => {
  try {
    const saved = JSON.parse(window.localStorage.getItem(DEMO_STORAGE_KEY))
    if (saved && Array.isArray(saved.incidents) && Array.isArray(saved.units)) {
      const initial = createDemoData()
      const routeData = {
        ...initial,
        edges: initial.edges.map((edge) => ({
          ...edge,
          ...saved.edges?.find((savedEdge) => Number(savedEdge.edge_id) === Number(edge.edge_id)),
          distance_km: edge.distance_km,
        })),
      }
      const migratedData = {
        ...initial,
        ...saved,
        nodes: Array.isArray(saved.nodes)
          ? [
              ...saved.nodes.map((node) => ({
                ...node,
                ...initial.nodes.find((seedNode) => Number(seedNode.node_id) === Number(node.node_id)),
              })),
              ...initial.nodes.filter((seedNode) => !saved.nodes.some((node) => Number(node.node_id) === Number(seedNode.node_id))),
            ]
          : initial.nodes,
        edges: Array.isArray(saved.edges)
          ? [
              ...saved.edges
                .filter((savedEdge) => ![6, 7, 8, 9, 10, 11, 12, 13, 14].includes(Number(savedEdge.edge_id)))
                .map((savedEdge) => {
                  const seededEdge = initial.edges.find((edge) => Number(edge.edge_id) === Number(savedEdge.edge_id))
                  return seededEdge
                    ? { ...seededEdge, ...savedEdge, distance_km: seededEdge.distance_km }
                    : savedEdge
                }),
              ...initial.edges.filter((edge) => [6, 7, 8, 9].includes(Number(edge.edge_id))),
              ...saved.edges.filter((savedEdge) => (
                !initial.edges.some((edge) => Number(edge.edge_id) === Number(savedEdge.edge_id))
                && ![6, 7, 8, 9, 10, 11, 12, 13, 14].includes(Number(savedEdge.edge_id))
              )),
            ]
          : initial.edges,
        incidents: saved.incidents.map((incident) => {
          const seededIncident = initial.incidents.find((item) => item.incident_id === Number(incident.incident_id))
          const nodeId = seededIncident?.location_node_id
            ?? (initial.nodes.some((node) => String(node.node_id) === String(incident.location_node_id))
              ? Number(incident.location_node_id)
              : initial.nodes[0].node_id)
          const locationNode = initial.nodes.find((node) => node.node_id === nodeId)
          return {
            ...seededIncident,
            ...incident,
            location_node_id: nodeId,
            location_latitude: locationNode.latitude,
            location_longitude: locationNode.longitude,
            barangay: 'Bulihan',
            people_affected: incident.people_affected ?? 1,
          }
        }),
        units: saved.units.map((unit) => ({
          ...initial.units.find((item) => item.unit_id === Number(unit.unit_id)),
          ...unit,
        })),
        dispatches: Array.isArray(saved.dispatches) ? saved.dispatches.map((dispatch) => {
          const initialDispatch = initial.dispatches.find((item) => item.dispatch_id === Number(dispatch.dispatch_id))
          const unit = routeData.units.find((item) => Number(item.unit_id) === Number(dispatch.unit_id))
          const incident = routeData.incidents.find((item) => Number(item.incident_id) === Number(dispatch.incident_id))
          const route = dispatch.status !== 'Completed' && unit && incident
            ? demoShortestPath(routeData, unit.current_node_id, incident.location_node_id)
            : null
          const savedRoute = { ...(dispatch.route || {}) }
          if (dispatch.status !== 'Completed') {
            delete savedRoute.geometry_positions
            delete savedRoute.source
          }
          return {
            ...initialDispatch,
            ...dispatch,
            route: {
              ...initialDispatch?.route,
              ...savedRoute,
              ...(dispatch.status !== 'Completed' ? {
                total_distance: route?.distanceKm ?? 0,
                node_ids: route?.nodeIds || [],
                edge_ids: route?.edgeIds || [],
                status: route ? 'Active' : 'Unreachable',
              } : {}),
            },
          }
        }) : initial.dispatches,
        logs: Array.isArray(saved.logs)
          ? saved.logs.map((log) => ({ ...log, action_type: normalizeLegacyBarangayNames(log.action_type) }))
          : initial.logs,
        notifications: Array.isArray(saved.notifications)
          ? saved.notifications.map((notification) => ({
              ...notification,
              message: normalizeLegacyBarangayNames(notification.message),
            }))
          : initial.notifications,
      }
      writeDemoData(migratedData)
      return migratedData
    }
  } catch {
    // Start with fresh sample records if browser storage is unavailable or invalid.
  }
  return createDemoData()
}

const writeDemoData = (data) => {
  try {
    window.localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(data))
  } catch {
    // Demo interactions still work for the current page when storage is unavailable.
  }
}

const readIncidentBarangays = () => {
  try {
    return JSON.parse(window.localStorage.getItem(INCIDENT_BARANGAY_KEY)) || {}
  } catch {
    return {}
  }
}

const saveIncidentBarangay = (incidentId, barangay) => {
  if (!incidentId || !barangay) return
  const labels = readIncidentBarangays()
  labels[String(incidentId)] = barangay
  try {
    window.localStorage.setItem(INCIDENT_BARANGAY_KEY, JSON.stringify(labels))
  } catch {
    // Keep the server-backed incident usable if browser storage is unavailable.
  }
}

const readIncidentCoordinates = () => {
  try {
    return JSON.parse(window.localStorage.getItem(INCIDENT_COORDINATE_KEY) || '{}') || {}
  } catch {
    return {}
  }
}

const readBarangayCoordinates = () => {
  try {
    return JSON.parse(window.localStorage.getItem(BARANGAY_COORDINATE_KEY) || '{}') || {}
  } catch {
    return {}
  }
}

const saveIncidentCoordinates = (incidentId, coordinates) => {
  if (!incidentId || !coordinates) return
  const saved = readIncidentCoordinates()
  saved[String(incidentId)] = coordinates
  try {
    window.localStorage.setItem(INCIDENT_COORDINATE_KEY, JSON.stringify(saved))
  } catch {
    // The returned incident remains usable if browser storage is unavailable.
  }
}

const addDemoLog = (data, userId, action) => {
  const nextId = Math.max(0, ...data.logs.map((log) => Number(log.log_id) || 0)) + 1
  data.logs.unshift({ log_id: nextId, user_id: userId, action_type: action, time: 'Just now' })
}

const addDemoNotification = (data, title, message) => {
  data.notifications ||= []
  const nextId = Math.max(0, ...data.notifications.map((item) => Number(item.notification_id) || 0)) + 1
  data.notifications.unshift({ notification_id: nextId, title, message, time: 'Just now', read: false })
}

const normalizeDemoData = (data) => {
  const incidents = data.incidents.map((item) => normalizeIncident(item, data.nodes))
  const units = data.units.map((item) => normalizeUnit(item, data.nodes))
  return {
    incidents,
    units,
    roads: data.edges.map((item) => normalizeRoad(item, data.nodes)),
    logs: data.logs.map(normalizeLog),
    notifications: data.notifications || [],
    roadReports: data.roadReports || [],
    routeProposals: data.routeProposals || [],
    plans: data.dispatches.map((item) => normalizeDispatch(item, incidents, units)),
    nodes: data.nodes,
  }
}

const demoShortestPath = (data, startId, endId) => {
  const startNode = data.nodes.find((node) => String(node.node_id) === String(startId))
  const endNode = data.nodes.find((node) => String(node.node_id) === String(endId))
  const routeFixtures = getDemoRouteFixtures(
    startId,
    endId,
    startNode ? [Number(startNode.latitude), Number(startNode.longitude)] : null,
    endNode ? [Number(endNode.latitude), Number(endNode.longitude)] : null,
    data.edges,
  )
  if (routeFixtures.length) return findRoadPath(routeFixtures, startId, endId)

  const roads = data.edges.map((edge) => ({
    ...edge,
    id: String(edge.edge_id),
    distanceKm: edge.distance_km,
    condition: edge.is_passable === true ? 'Passable' : edge.is_passable === false ? 'Impassable' : 'Unknown',
  }))
  return findRoadPath(roads, startId, endId)
}

const demoDispatchRecommendations = () => {
  const data = readDemoData()
  return recommendDemoAssignments(
    data.units,
    data.incidents,
    (unit, incident) => demoShortestPath(data, unit.current_node_id, incident.location_node_id),
  )
}

const request = async (path, options) => {
  const response = await fetch(`${API_URL}${path}`, { ...options, credentials: apiCredentials })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.message || `Request failed: ${response.status}`)
  return body
}

export const getStaffSession = async () => (await request('/auth/session')).user

export const loginStaff = async (username, password) => {
  const result = await request('/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  return result.user
}

export const logoutStaff = () => request('/auth/logout', { method: 'POST' })

export const getStaffUsers = async () => listFrom(await request('/users'), 'users')

export const createStaffUser = async ({ full_name, username, password, role, unit_id }) => {
  const result = await request('/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ full_name, username, password, role, unit_id }),
  })
  return result.user
}

export const updateStaffUserProfile = async (userId, { full_name, username, password }) => {
  const result = await request(`/users/${userId}/profile`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ full_name, username, password }),
  })
  return result.user
}

export const verifyIncident = async (incidentId, action, reason = '') => {
  if (demoMode) {
    const data = readDemoData()
    const incident = data.incidents.find((item) => String(item.incident_id) === String(incidentId))
    if (!incident) throw new Error('Incident not found')
    if (incident.verification_status && incident.verification_status !== 'Pending verification') {
      throw new Error('The report is no longer pending verification.')
    }
    incident.verification_status = action === 'Verify' ? 'Verified' : 'Rejected'
    incident.status = action === 'Verify' ? 'Pending' : 'Rejected'
    incident.rejection_reason = action === 'Reject' ? reason : null
    addDemoLog(data, DEFAULT_USER_ID, `${action === 'Verify' ? 'Verified' : 'Rejected'} incident ${incidentId}`)
    addDemoNotification(data, action === 'Reject' ? 'Report rejected' : 'Report verified',
      action === 'Reject' ? `Report ${incidentId} was rejected: ${reason}` : `Report ${incidentId} was verified.`)
    writeDemoData(data)
    return { incident }
  }
  return request(`/incidents/${incidentId}/verification`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, reason }),
  })
}

export const setStaffUserActive = async (userId, is_active) => {
  const result = await request(`/users/${userId}/active`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ is_active }),
  })
  return result.user
}

export const setStaffUserRole = async (userId, role, unit_id) => {
  const result = await request(`/users/${userId}/role`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role, unit_id }),
  })
  return result.user
}

const listFrom = (body, ...keys) => {
  if (Array.isArray(body)) return body
  for (const key of [...keys, 'data', 'results']) {
    if (Array.isArray(body?.[key])) return body[key]
  }
  return []
}

const value = (record, ...keys) => keys.map((key) => record?.[key]).find((item) => item !== undefined && item !== null)
const getId = (record) => value(record, 'id', 'incident_id', 'unit_id', 'node_id', 'edge_id', 'dispatch_id', 'route_id', 'log_id')
const distanceBetweenNodeCoordinates = (first, second) => {
  const radians = (degrees) => degrees * Math.PI / 180
  const latitude1 = radians(Number(first.latitude))
  const latitude2 = radians(Number(second.latitude))
  const latitudeDelta = latitude2 - latitude1
  const longitudeDelta = radians(Number(second.longitude) - Number(first.longitude))
  const haversine = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(latitude1) * Math.cos(latitude2) * Math.sin(longitudeDelta / 2) ** 2
  return 6371 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine))
}
const getNodeRoadName = (node) => value(node, 'name', 'road_name', 'roadName', 'street_name', 'streetName')
const normalizeIncident = (incident, nodes, barangayLabels = {}) => {
  const nodeId = value(incident, 'location_node_id', 'locationNodeId')
  const node = nodes.find((item) => String(getId(item)) === String(nodeId))
  const id = getId(incident)
  const barangay = value(incident, 'barangay', 'location_name') || barangayLabels[String(id)] || (nodeId ? getNodeRoadName(node) || `Node ${nodeId}` : 'Location not set')
  const storedCoordinates = readIncidentCoordinates()[String(id)]
  const barangayCoordinates = readBarangayCoordinates()[barangay]
  const latitude = Number(value(incident, 'location_latitude', 'locationLatitude') ?? storedCoordinates?.latitude ?? barangayCoordinates?.latitude)
  const longitude = Number(value(incident, 'location_longitude', 'locationLongitude') ?? storedCoordinates?.longitude ?? barangayCoordinates?.longitude)
  const urgency = value(incident, 'urgency_level', 'urgencyLevel', 'priority') || 'Medium'
  const rawStatus = value(incident, 'status') || 'Pending'
  const verificationStatus = value(incident, 'verification_status', 'verificationStatus')
    || (rawStatus === 'Pending' ? 'Pending verification' : 'Verified')

  return {
    ...incident,
    id: String(id ?? ''),
    barangay,
    type: value(incident, 'type', 'incident_type') || 'Assistance request',
    priority: String(urgency).charAt(0).toUpperCase() + String(urgency).slice(1).toLowerCase(),
    people: value(incident, 'people', 'people_affected') ?? '—',
    status: rawStatus,
    verificationStatus,
    reported: value(incident, 'submitted_at', 'reported', 'created_at', 'reported_at') || '—',
    source: value(incident, 'source') || 'Unknown',
    hasPhoto: value(incident, 'has_photo', 'hasPhoto') === true,
    location: Number.isFinite(latitude) && Number.isFinite(longitude)
      ? [latitude, longitude]
      : node ? [Number(value(node, 'latitude')), Number(value(node, 'longitude'))] : [14.8582597, 120.8012928],
    locationNodeId: nodeId,
    locationNodeName: getNodeRoadName(node),
  }
}

const normalizeUnit = (unit, nodes) => {
  const nodeId = value(unit, 'current_node_id', 'currentNodeId')
  const node = nodes.find((item) => String(getId(item)) === String(nodeId))
  const rawStatus = String(value(unit, 'status') || 'Unknown').toLowerCase().replaceAll('_', ' ')
  const status = rawStatus === 'assigned' || rawStatus === 'deployed'
    ? 'Assigned'
    : rawStatus === 'en route' ? 'En route'
      : rawStatus === 'unavailable' || rawStatus === 'under maintenance' || rawStatus === 'maintenance'
        ? 'Unavailable'
        : rawStatus === 'available' ? 'Available' : 'Unknown'

  return {
    ...unit,
    id: String(getId(unit) ?? ''),
    name: value(unit, 'name', 'unit_name') || `Rescue Unit ${getId(unit)}`,
    type: value(unit, 'type', 'unit_type') || 'Rescue unit',
    capacity: value(unit, 'capacity') ?? '—',
    status,
    currentNodeName: getNodeRoadName(node),
    location: node ? [Number(value(node, 'latitude')), Number(value(node, 'longitude'))] : [14.8582597, 120.8012928],
  }
}

const normalizeRoad = (edge, nodes, { allowRouterGeometry = false } = {}) => {
  const fromId = value(edge, 'from_node_id', 'fromNodeId')
  const toId = value(edge, 'to_node_id', 'toNodeId')
  const from = nodes.find((item) => String(getId(item)) === String(fromId))
  const to = nodes.find((item) => String(getId(item)) === String(toId))
  const passable = value(edge, 'is_passable', 'isPassable')
  const storedDistance = value(edge, 'distance_km', 'distanceKm', 'distance')
  const { positions: geometryPositions, error: geometryError } = normalizeRoadGeometry(
    value(edge, 'geometry_geojson', 'geometryGeoJSON'),
    from,
    to,
  )

  return {
    ...edge,
    id: String(getId(edge) ?? ''),
    name: value(edge, 'name', 'road_name') || '',
    segment: `${fromId ?? '?'} → ${toId ?? '?'}`,
    condition: passable === false ? 'Impassable' : passable === true ? 'Passable' : 'Unknown',
    distanceKm: storedDistance ?? null,
    distanceEstimated: value(edge, 'distance_estimated', 'distanceEstimated') === true,
    lastVerifiedAt: value(edge, 'last_verified_at', 'lastVerifiedAt'),
    expiresAt: value(edge, 'expires_at', 'expiresAt'),
    hasConflict: value(edge, 'has_conflict', 'hasConflict') === true,
    allowRouterGeometry,
    geometryPositions,
    geometryError,
    depth: 'Not recorded',
    updated: value(edge, 'updated', 'updated_at') || '—',
    from,
    to,
  }
}

const normalizeDispatch = (dispatch, incidents = [], units = []) => {
  const id = value(dispatch, 'dispatch_id', 'dispatchId', 'id')
  const incidentId = value(dispatch, 'incident_id', 'incidentId')
  const unitId = value(dispatch, 'unit_id', 'unitId')
  const route = dispatch.route || dispatch.routes?.[0] || dispatch
  const incidentStatus = value(dispatch, 'incident_status', 'incidentStatus')
  const dispatchStatus = value(dispatch, 'dispatch_status', 'status')
    || (incidentStatus === 'In Progress' ? 'En route' : incidentStatus === 'Resolved' ? 'Completed' : incidentStatus === 'Assigned' ? 'Assigned' : 'Dispatched')
  const routeStatus = value(dispatch, 'route_status', 'routeStatus') || value(route, 'status', 'route_status') || 'Active'

  return {
    id: `DISPATCH-${id}`,
    dispatchId: String(id ?? ''),
    createdAt: value(dispatch, 'created_at', 'createdAt') || '—',
    status: dispatchStatus,
    routeStatus,
    assignments: [{
      incidentId: String(incidentId ?? '—'),
      barangay: value(dispatch, 'barangay') || incidents.find((item) => item.id === String(incidentId))?.barangay || `Incident ${incidentId ?? '—'}`,
      unitId: String(unitId ?? '—'),
      unitName: value(dispatch, 'unit_name', 'unitName') || units.find((item) => item.id === String(unitId))?.name || `Unit ${unitId ?? '—'}`,
      eta: routeStatus === 'Unreachable'
        ? '—'
        : value(route, 'total_distance', 'totalDistance') != null ? `${Number(value(route, 'total_distance', 'totalDistance')).toFixed(2)} km` : '—',
      priority: value(dispatch, 'urgency_level', 'urgencyLevel', 'priority') || '—',
      route: value(route, 'route_id', 'routeId') || 'Route recorded',
      distanceKm: routeStatus === 'Unreachable' ? null : value(route, 'total_distance', 'totalDistance') ?? null,
      nodeIds: routeStatus === 'Unreachable' ? [] : value(route, 'node_ids', 'nodeIds') || [],
      edgeIds: routeStatus === 'Unreachable' ? [] : value(route, 'edge_ids', 'edgeIds') || [],
    }],
  }
}

const normalizeLog = (log) => ({
  id: String(getId(log) ?? ''),
  time: value(log, 'time', 'created_at', 'createdAt') || '—',
  text: value(log, 'action_type', 'actionType', 'text') || 'System action',
  actor: value(log, 'user_name', 'userName') || '',
  role: value(log, 'role') || '',
  userId: value(log, 'user_id', 'userId'),
})

export const resolveBarangayLocation = async (barangay, nodes) => {
  const nodeCoordinates = nodes.map((node) => ({
    id: value(node, 'node_id', 'nodeId', 'id'),
    latitude: Number(value(node, 'latitude')),
    longitude: Number(value(node, 'longitude')),
  })).filter((node) => node.id != null && Number.isFinite(node.latitude) && Number.isFinite(node.longitude))
  if (!nodeCoordinates.length) throw new Error('No road-network nodes are available for location matching')

  let coordinates = (demoMode ? demoBarangayLocations[barangay] : null)
    || readBarangayCoordinates()[barangay]
    || null

  if (!coordinates) {
    const query = encodeURIComponent(`${barangay}, Malolos, Bulacan, Philippines`)
    let nominatimError = ''
    try {
      const response = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=ph&q=${query}`, {
        headers: { Accept: 'application/json' },
      })
      if (!response.ok) throw new Error(`OpenStreetMap geocoder returned ${response.status}`)
      const results = await response.json()
      const result = results.find((candidate) => (
        candidate.display_name?.includes('Malolos') && candidate.display_name?.includes('Bulacan')
      ))
      if (!result) throw new Error('OpenStreetMap did not return a Malolos, Bulacan location')
      const candidateCoordinates = { latitude: Number(result.lat), longitude: Number(result.lon) }
      if (!Number.isFinite(candidateCoordinates.latitude) || !Number.isFinite(candidateCoordinates.longitude)) {
        throw new Error('OpenStreetMap returned invalid coordinates')
      }
      coordinates = candidateCoordinates
    } catch (error) {
      nominatimError = error.message || 'OpenStreetMap geocoder failed'
    }

    if (!coordinates) {
      try {
        const response = await fetch(`https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates?SingleLine=${query}&f=json&maxLocations=5`, {
          headers: { Accept: 'application/json' },
        })
        if (!response.ok) throw new Error(`Alternative geocoder returned ${response.status}`)
        const body = await response.json()
        const candidate = body.candidates?.find((item) => (
          item.address?.includes('Malolos') && item.address?.includes('Bulacan')
        ))
        if (!candidate) throw new Error('Alternative geocoder did not return a Malolos, Bulacan location')
        const candidateCoordinates = { latitude: Number(candidate.location.y), longitude: Number(candidate.location.x) }
        if (!Number.isFinite(candidateCoordinates.latitude) || !Number.isFinite(candidateCoordinates.longitude)) {
          throw new Error('Alternative geocoder returned invalid coordinates')
        }
        coordinates = candidateCoordinates
      } catch (error) {
        throw new Error(`Could not locate ${barangay} in Malolos. OpenStreetMap: ${nominatimError}. Alternative geocoder: ${error.message || 'request failed'}.`, { cause: error })
      }
    }

    if (!Number.isFinite(coordinates.latitude) || !Number.isFinite(coordinates.longitude)) {
      throw new Error('The map service returned invalid coordinates for this barangay.')
    }
    try {
      const saved = readBarangayCoordinates()
      window.localStorage.setItem(BARANGAY_COORDINATE_KEY, JSON.stringify({ ...saved, [barangay]: coordinates }))
    } catch {
      // Geocoding can still be used for this request without browser storage.
    }
  }

  const radians = (degrees) => degrees * Math.PI / 180
  const distanceSquared = (node) => {
    const latitudeDelta = radians(node.latitude - coordinates.latitude)
    const longitudeDelta = radians(node.longitude - coordinates.longitude)
    const latitude = radians(coordinates.latitude)
    return latitudeDelta ** 2 + Math.cos(latitude) ** 2 * longitudeDelta ** 2
  }
  return {
    locationNodeId: String(nodeCoordinates.reduce((nearest, node) => distanceSquared(node) < distanceSquared(nearest) ? node : nearest).id),
    location: [coordinates.latitude, coordinates.longitude],
  }
}

<<<<<<< HEAD

export const loadDashboard = async () => {
=======
export const resolveBarangayNodeId = async (barangay, nodes) => (
  (await resolveBarangayLocation(barangay, nodes)).locationNodeId
)

export const loadDashboard = async (role) => {
  if (USE_DEMO_DATA) {
    demoMode = true
    return { ...normalizeDemoData(readDemoData()), errors: [], source: 'demo' }
  }

  const canViewIncidents = ['Coordinator', 'Barangay personnel', 'Dispatcher', 'Super Administrator'].includes(role)
  const canViewDispatches = ['Coordinator', 'Dispatcher', 'Super Administrator'].includes(role)
  const canViewUnits = canViewDispatches || ['Administrator', 'Super Administrator'].includes(role)
  const canReviewRoadReports = ['Coordinator', 'Super Administrator'].includes(role)
  const canReviewRouteProposals = ['Coordinator', 'Super Administrator'].includes(role)
>>>>>>> 2d0d079ecee48ae203fcbfaaf0a5b4f3b74ca029
  const requests = [
    canViewIncidents ? request('/incidents') : Promise.resolve([]),
    canViewUnits ? request('/units') : Promise.resolve([]),
    request('/roads/nodes'),
    request('/roads/edges'),
    canViewDispatches ? request('/dispatches') : Promise.resolve({ dispatches: [] }),
    ['Administrator', 'Super Administrator'].includes(role) ? request('/logs') : Promise.resolve({ logs: [] }),
    request('/notifications'),
    canReviewRoadReports ? request('/road-reports') : Promise.resolve({ reports: [] }),
    canReviewRouteProposals ? request('/dispatches/route-proposals') : Promise.resolve({ proposals: [] }),
  ]
<<<<<<< HEAD

  const paths = [
    '/api/incidents',
    '/api/units',
    '/api/roads/nodes',
    '/api/roads/edges',
    '/api/dispatches',
    '/api/logs',
  ]

  const results = await Promise.allSettled(requests)

  const errors = results.flatMap((result, index) =>
    result.status === 'rejected'
      ? [`${paths[index]}: ${result.reason?.message || 'request failed'}`]
      : []
  )

  // Do not display incomplete or demo data as if it were live data.
  if (errors.length > 0) {
    demoMode = false
    throw new Error(`Could not load live database data: ${errors.join('; ')}`)
  }

  const [
    incidentBody,
    unitBody,
    nodeBody,
    edgeBody,
    dispatchBody,
    logBody,
  ] = results.map((result) => result.value)
=======
  const paths = ['/incidents', '/units', '/roads/nodes', '/roads/edges', '/dispatches', '/logs', '/notifications', '/road-reports', '/dispatches/route-proposals'].map((path) => `${API_URL}${path}`)
  const results = await Promise.allSettled(requests)
  const errors = results.flatMap((result, index) => result.status === 'rejected'
    ? [`${paths[index]}: ${result.reason?.message || 'request failed'}`]
    : [])
  const [incidentBody, unitBody, nodeBody, edgeBody, dispatchBody, logBody, notificationBody, roadReportBody, routeProposalBody] = results.map((result) => (
    result.status === 'fulfilled' ? result.value : {}
  ))
>>>>>>> 2d0d079ecee48ae203fcbfaaf0a5b4f3b74ca029

  const nodes = listFrom(nodeBody, 'nodes', 'roadNodes', 'road_nodes')
  const barangayLabels = readIncidentBarangays()

  const incidents = listFrom(incidentBody, 'incidents')
    .map((item) => normalizeIncident(item, nodes, barangayLabels))

<<<<<<< HEAD
  const units = listFrom(unitBody, 'units', 'rescueUnits', 'rescue_units')
    .map((item) => normalizeUnit(item, nodes))

  const roads = listFrom(edgeBody, 'edges', 'roadEdges', 'road_edges')
    .map((item) => normalizeRoad(item, nodes))

  const dispatches = listFrom(dispatchBody, 'dispatches')
    .map((item) => normalizeDispatch(item, incidents, units))
=======
  if (errors.length) {
    throw new Error(`Backend API unavailable: ${errors.join('; ')}`)
  }
>>>>>>> 2d0d079ecee48ae203fcbfaaf0a5b4f3b74ca029

  demoMode = false

  return {
    incidents,
    units,
    roads,
<<<<<<< HEAD
=======
    logs: listFrom(logBody, 'logs', 'systemLogs', 'system_logs').map(normalizeLog),
    notifications: listFrom(notificationBody, 'notifications').map((item) => ({
      ...item,
      read: Boolean(item.read_at),
      time: item.created_at,
    })),
    roadReports: listFrom(roadReportBody, 'reports'),
    routeProposals: listFrom(routeProposalBody, 'proposals'),
    plans: dispatches,
>>>>>>> 2d0d079ecee48ae203fcbfaaf0a5b4f3b74ca029
    nodes,
    plans: dispatches,
    logs: listFrom(logBody, 'logs', 'systemLogs', 'system_logs')
      .map(normalizeLog),
    notifications: [],
    errors: [],
    source: 'api',
  }
}

<<<<<<< HEAD

export const createIncident = async ({ urgency_level, location_node_id, people_affected, barangay, reported_by = DEFAULT_USER_ID }) => {
=======
export const createIncident = async ({ urgency_level, location_node_id, location_latitude, location_longitude, people_affected, barangay, source = 'Phone', photo_data_url, reported_by = DEFAULT_USER_ID }) => {
>>>>>>> 2d0d079ecee48ae203fcbfaaf0a5b4f3b74ca029
  if (demoMode) {
    const data = readDemoData()
    const incident_id = Math.max(0, ...data.incidents.map((item) => Number(item.incident_id) || 0)) + 1
    const incident = {
      incident_id, reported_by, location_node_id: Number(location_node_id), location_latitude, location_longitude,
      people_affected: Number(people_affected), barangay, urgency_level, source, has_photo: false,
      status: 'Pending', verification_status: source === 'Phone' || source === 'Message' ? 'Verified' : 'Pending verification',
    }
    data.incidents.unshift(incident)
    addDemoLog(data, reported_by, `Created incident ${incident_id}`)
    addDemoNotification(data, `New ${urgency_level} incident`, `${barangay} needs ${people_affected} residents assisted.`)
    writeDemoData(data)
    return incident
  }
  const body = await request('/incidents', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      urgency_level,
      location_node_id: Number(location_node_id),
      location_latitude: Number(location_latitude),
      location_longitude: Number(location_longitude),
      people_affected: Number(people_affected),
      reported_by: Number(reported_by),
      barangay,
      source,
      photo_data_url,
    }),
  })
  const incident = body.incident || body
  saveIncidentBarangay(getId(incident), barangay)
  saveIncidentCoordinates(getId(incident), { latitude: Number(location_latitude), longitude: Number(location_longitude) })
  return incident
}

export const updateUnit = async (id, status, { reason, confirmReturn = false } = {}) => {
  if (!['Available', 'Assigned', 'En route', 'Unavailable'].includes(status)) throw new Error('Invalid rescue unit status')
  if (demoMode) {
    const data = readDemoData()
    const unit = data.units.find((item) => String(item.unit_id) === String(id))
    if (!unit) throw new Error('Rescue unit not found')
    if (status === 'Unavailable' && String(reason || '').trim().length < 5) {
      throw new Error('Enter a reason of at least 5 characters when making a unit unavailable.')
    }
    if (status === 'Available' && unit.status === 'Unavailable' && !confirmReturn) {
      throw new Error('Coordinator confirmation is required to return an unavailable unit to Available.')
    }
    if (status === 'Available' && data.dispatches.some((dispatch) => (
      Number(dispatch.unit_id) === Number(id) && ['Assigned', 'En route'].includes(dispatch.status)
    ))) {
      throw new Error('Complete or reassign the active dispatch before returning this unit to Available.')
    }
    unit.status = status
    unit.unavailable_reason = status === 'Unavailable' ? String(reason || '').trim() : null
    const proposals = []
    if (status === 'Unavailable') {
      const activeDispatches = data.dispatches.filter((dispatch) => (
        Number(dispatch.unit_id) === Number(id) && ['Assigned', 'En route'].includes(dispatch.status)
      ))
      for (const dispatch of activeDispatches) {
        const incident = data.incidents.find((item) => Number(item.incident_id) === Number(dispatch.incident_id))
        if (!incident) continue
        const candidate = data.units
          .filter((item) => (
            Number(item.unit_id) !== Number(id)
            && item.status.toLowerCase() === 'available'
            && Number(item.capacity) >= Number(incident.people_affected ?? 1)
          ))
          .map((item) => ({ unit: item, path: demoShortestPath(data, item.current_node_id, incident.location_node_id) }))
          .filter((item) => item.path)
          .sort((first, second) => first.path.distanceKm - second.path.distanceKm
            || Number(first.unit.unit_id) - Number(second.unit.unit_id))[0]
        const proposal = {
          proposal_id: String(Math.max(0, ...(data.routeProposals || []).map((item) => Number(item.proposal_id) || 0)) + 1),
          proposal_type: 'Unit replacement',
          dispatch_id: String(dispatch.dispatch_id),
          incident_id: String(incident.incident_id),
          barangay: incident.barangay,
          unit_id: String(unit.unit_id),
          unit_type: unit.type || unit.unit_type,
          replacement_unit_id: candidate ? String(candidate.unit.unit_id) : null,
          replacement_unit_type: candidate ? candidate.unit.type || candidate.unit.unit_type : null,
          reason: candidate
            ? `${unit.name || `Rescue Unit ${unit.unit_id}`} is unavailable: ${String(reason).trim()} Proposed replacement: ${candidate.unit.name || `Rescue Unit ${candidate.unit.unit_id}`}.`
            : `${unit.name || `Rescue Unit ${unit.unit_id}`} is unavailable: ${String(reason).trim()} No available unit has sufficient capacity and a passable route.`,
          node_ids: candidate?.path.nodeIds || [],
          edge_ids: candidate?.path.edgeIds || [],
          total_distance: candidate?.path.distanceKm ?? null,
          route_status: candidate ? 'Active' : 'Unreachable',
          status: 'Pending',
          created_at: new Date().toISOString(),
        }
        const oldProposalIndex = (data.routeProposals || []).findIndex((item) => (
          String(item.dispatch_id) === String(dispatch.dispatch_id) && item.status === 'Pending'
        ))
        if (oldProposalIndex >= 0) data.routeProposals[oldProposalIndex] = proposal
        else data.routeProposals = [proposal, ...(data.routeProposals || [])]
        proposals.push(proposal)
      }
    }
    addDemoLog(data, DEFAULT_USER_ID, `Updated rescue unit ${id} to ${status}`)
    if (proposals.length) {
      addDemoLog(data, DEFAULT_USER_ID, `Unit ${id} unavailable; coordinator review requested for dispatches ${proposals.map((item) => item.dispatch_id).join(', ')}`)
    }
    addDemoNotification(data, 'Rescue unit updated', `${unit.name || `Unit ${id}`} is now ${status.toLowerCase()}.`)
    writeDemoData(data)
    return { ...unit, proposals }
  }
  const body = await request(`/units/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status, reason, confirm_return: confirmReturn }),
  })
  return body.unit || body
}

export const submitRoadReport = async ({ edge_id, is_passable, photo_data_url }) => {
  if (demoMode) {
    const data = readDemoData()
    const report = {
      road_report_id: String(Math.max(0, ...(data.roadReports || []).map((item) => Number(item.road_report_id) || 0)) + 1),
      edge_id: String(edge_id),
      is_passable,
      source: 'Simulated staff report',
      verification_status: 'Pending verification',
      received_at: new Date().toISOString(),
      has_photo: false,
    }
    data.roadReports = [report, ...(data.roadReports || [])]
    addDemoLog(data, DEFAULT_USER_ID, `Submitted simulated road report for edge ${edge_id}`)
    addDemoNotification(data, 'Road report awaiting verification', `A report was submitted for road edge ${edge_id}.`)
    writeDemoData(data)
    return { report }
  }
  return request('/road-reports', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ edge_id: Number(edge_id), is_passable, photo_data_url }),
  })
}

export const reviewRoadReport = async (reportId, action, options = {}) => {
  if (demoMode) {
    const data = readDemoData()
    const report = (data.roadReports || []).find((item) => String(item.road_report_id) === String(reportId))
    if (!report) throw new Error('Road report not found')
    if (action === 'Reject') {
      report.verification_status = 'Rejected'
      report.rejection_reason = options.reason
    } else {
      report.verification_status = 'Verified'
      report.is_passable = action === 'Update' ? options.is_passable : report.is_passable
      report.verified_at = new Date().toISOString()
      report.expires_at = new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString()
      const verified = data.roadReports.filter((item) => (
        String(item.edge_id) === String(report.edge_id)
        && item.verification_status === 'Verified'
        && new Date(item.expires_at) > new Date()
      ))
      const states = new Set(verified.map((item) => item.is_passable))
      const edge = data.edges.find((item) => String(item.edge_id) === String(report.edge_id))
      if (edge) edge.is_passable = states.size === 1 ? [...states][0] : null
      if (edge && edge.is_passable !== true) {
        for (const dispatch of data.dispatches.filter((item) => (
          ['Assigned', 'En route'].includes(item.status)
          && (item.route?.edge_ids || []).map(String).includes(String(edge.edge_id))
        ))) {
          const unit = data.units.find((item) => Number(item.unit_id) === Number(dispatch.unit_id))
          const incident = data.incidents.find((item) => Number(item.incident_id) === Number(dispatch.incident_id))
          if (!unit || !incident) continue
          const path = demoShortestPath(data, unit.current_node_id, incident.location_node_id)
          const route = dispatch.route || {}
          const samePath = path && route.status !== 'Unreachable'
            && JSON.stringify((route.edge_ids || []).map(String)) === JSON.stringify(path.edgeIds.map(String))
          if (samePath) continue
          const proposal = {
            proposal_id: String(Math.max(0, ...(data.routeProposals || []).map((item) => Number(item.proposal_id) || 0)) + 1),
            dispatch_id: String(dispatch.dispatch_id),
            incident_id: String(incident.incident_id),
            barangay: incident.barangay,
            unit_id: String(unit.unit_id),
            unit_type: unit.unit_type,
            reason: `Simulated impassable road report for edge ${edge.edge_id}.`,
            node_ids: path?.nodeIds || [],
            edge_ids: path?.edgeIds || [],
            total_distance: path?.distanceKm ?? null,
            route_status: path ? 'Active' : 'Unreachable',
            status: 'Pending',
            created_at: new Date().toISOString(),
          }
          const oldProposalIndex = (data.routeProposals || []).findIndex((item) => (
            String(item.dispatch_id) === String(dispatch.dispatch_id) && item.status === 'Pending'
          ))
          if (oldProposalIndex >= 0) data.routeProposals[oldProposalIndex] = proposal
          else data.routeProposals = [proposal, ...(data.routeProposals || [])]
        }
      }
    }
    report.updated_at = new Date().toISOString()
    addDemoLog(data, DEFAULT_USER_ID, `${action} simulated road report ${reportId}`)
    writeDemoData(data)
    return { report }
  }
  return request(`/road-reports/${reportId}/verification`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...options }),
  })
}

export const decideRouteProposal = async (proposalId, decision) => {
  if (demoMode) {
    const data = readDemoData()
    const proposal = (data.routeProposals || []).find((item) => (
      String(item.proposal_id) === String(proposalId) && item.status === 'Pending'
    ))
    if (!proposal) throw new Error('Pending route proposal not found')
    if (decision === 'Confirm') {
      const dispatch = data.dispatches.find((item) => String(item.dispatch_id) === String(proposal.dispatch_id))
      if (!dispatch || !['Assigned', 'En route'].includes(dispatch.status)) throw new Error('The dispatch is no longer active.')
      if (proposal.proposal_type === 'Unit replacement') {
        const replacement = data.units.find((item) => String(item.unit_id) === String(proposal.replacement_unit_id))
        const incident = data.incidents.find((item) => String(item.incident_id) === String(dispatch.incident_id))
        if (!replacement || replacement.status.toLowerCase() !== 'available'
          || Number(replacement.capacity) < Number(incident?.people_affected ?? 1)) {
          throw new Error('The proposed replacement is no longer available or has insufficient capacity.')
        }
        const currentPath = demoShortestPath(data, replacement.current_node_id, incident.location_node_id)
        const pathMatches = currentPath
          && JSON.stringify(currentPath.nodeIds.map(String)) === JSON.stringify(proposal.node_ids.map(String))
          && JSON.stringify(currentPath.edgeIds.map(String)) === JSON.stringify(proposal.edge_ids.map(String))
          && Number(currentPath.distanceKm) === Number(proposal.total_distance)
        if (!pathMatches) throw new Error('Road conditions changed; refresh and review a new replacement proposal.')
        dispatch.unit_id = Number(replacement.unit_id)
        dispatch.assigned_by = DEFAULT_USER_ID
        dispatch.status = 'Assigned'
        replacement.status = 'Deployed'
        if (incident) incident.status = 'Assigned'
      }
      dispatch.route = {
        ...dispatch.route,
        total_distance: proposal.total_distance ?? 0,
        node_ids: proposal.node_ids,
        edge_ids: proposal.edge_ids,
        status: proposal.route_status,
      }
    }
    proposal.status = decision === 'Confirm' ? 'Confirmed' : 'Cancelled'
    proposal.resolved_at = new Date().toISOString()
    addDemoLog(data, DEFAULT_USER_ID, `${decision === 'Confirm' ? 'Confirmed' : 'Cancelled'} route proposal ${proposalId}`)
    addDemoNotification(data, 'Dispatch route proposal updated', `Route proposal ${proposalId} was ${proposal.status.toLowerCase()}.`)
    writeDemoData(data)
    return { proposal }
  }
  return request(`/dispatches/route-proposals/${proposalId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ decision }),
  })
}

export const createDispatch = async ({ unit_id, incident_id, assigned_by, distanceKm, nodeIds, edgeIds, routeStatus, geometryPositions }) => {
  if (demoMode) {
    const data = readDemoData()
    const unit = data.units.find((item) => String(item.unit_id) === String(unit_id))
    const incident = data.incidents.find((item) => String(item.incident_id) === String(incident_id))
    if (!unit || !incident) throw new Error('The selected unit or incident is no longer available')
    if (unit.status !== 'Available' || incident.status !== 'Pending' ||
      String(incident.verification_status ?? incident.verificationStatus).toLowerCase() !== 'verified') {
      throw new Error('The selected unit or incident is no longer available for dispatch')
    }
    const dispatch = {
      dispatch_id: Math.max(0, ...data.dispatches.map((item) => Number(item.dispatch_id) || 0)) + 1,
      unit_id: Number(unit_id),
      incident_id: Number(incident_id),
      assigned_by: Number(assigned_by ?? DEFAULT_USER_ID),
      status: 'Assigned',
      route: {
        total_distance: distanceKm,
        node_ids: nodeIds,
        edge_ids: edgeIds,
        status: routeStatus || (nodeIds?.length ? 'Active' : 'Unreachable'),
        ...(geometryPositions?.length ? { geometry_positions: geometryPositions } : {}),
      },
    }
    data.dispatches.unshift(dispatch)
    unit.status = 'Deployed'
    incident.status = 'Assigned'
    addDemoLog(data, dispatch.assigned_by, `Created dispatch ${dispatch.dispatch_id}`)
    addDemoNotification(data, 'Dispatch assigned', `${unit.name || `Unit ${unit_id}`} assigned to ${incident.barangay || `incident ${incident_id}`}.`)
    writeDemoData(data)
    return dispatch
  }
  const body = await request('/dispatches', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ unit_id: Number(unit_id), incident_id: Number(incident_id) }),
  })
  return body.dispatch || body
}

export const checkHealth = () => request('/health')

export const getRoadGeometry = async (road) => {
  if (road.geometryPositions?.length) return road.geometryPositions
  if (!road.allowRouterGeometry) {
    throw new Error(`Road edge ${road.id}: verified geometry is not recorded`)
  }
  if (!road.from || !road.to) {
    throw new Error(`Road edge ${road.id}: endpoint nodes are unavailable`)
  }

  const start = [Number(road.from.longitude), Number(road.from.latitude)]
  const end = [Number(road.to.longitude), Number(road.to.latitude)]
  const viaCoordinates = Array.isArray(road.viaCoordinates) ? road.viaCoordinates : []
  const routeCoordinates = [start, ...viaCoordinates, end]
  if (![...start, ...end].every(Number.isFinite)) {
    throw new Error(`Road edge ${road.id}: endpoint coordinates are invalid`)
  }
  if (viaCoordinates.some((coordinate) => !Array.isArray(coordinate)
    || coordinate.length !== 2
    || !coordinate.every(Number.isFinite))) {
    throw new Error(`Road edge ${road.id}: via coordinates are invalid`)
  }
  const key = `demo-edge:${road.id}:${routeCoordinates.flat().join(',')}`
  if (roadGeometryCache.has(key)) return roadGeometryCache.get(key)

  const coordinates = routeCoordinates.map((coordinate) => coordinate.join(',')).join(';')
  const geometryRequest = (async () => {
    const response = await fetch(`https://router.project-osrm.org/route/v1/driving/${coordinates}?overview=full&geometries=geojson&steps=false`)
    if (!response.ok) throw new Error(`Road edge ${road.id} geometry request failed: ${response.status}`)
    const body = await response.json()
    const geometry = body.code === 'Ok' ? body.routes?.[0]?.geometry?.coordinates : null
    if (!Array.isArray(geometry) || geometry.length < 2) {
      throw new Error(`No road-following geometry returned for road edge ${road.id}`)
    }

    const positions = geometry.map(([longitude, latitude]) => [Number(latitude), Number(longitude)])
    if (positions.some(([latitude, longitude]) => !Number.isFinite(latitude) || !Number.isFinite(longitude))) {
      throw new Error(`Road edge ${road.id} geometry contains invalid coordinates`)
    }
    const endpointDistance = (position, endpoint) => distanceBetweenNodeCoordinates(
      { latitude: position[0], longitude: position[1] },
      { latitude: endpoint[1], longitude: endpoint[0] },
    )
    if (endpointDistance(positions[0], start) > 0.1 || endpointDistance(positions.at(-1), end) > 0.1) {
      throw new Error(`Road edge ${road.id} does not reach its graph node on the drivable network`)
    }
    return positions
  })()
  roadGeometryCache.set(key, geometryRequest)
  try {
    return await geometryRequest
  } catch (error) {
    roadGeometryCache.delete(key)
    throw error
  }
}

export const updateDispatchStatus = async (dispatchId, status) => {
  if (!['Assigned', 'En route', 'Completed'].includes(status)) throw new Error('Invalid dispatch status')
  if (!demoMode) {
    const body = await request(`/dispatches/${dispatchId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    })
    return body.dispatch || body
  }
  const data = readDemoData()
  const dispatch = data.dispatches.find((item) => String(item.dispatch_id) === String(dispatchId))
  if (!dispatch) throw new Error('Dispatch record not found')

  dispatch.status = status
  if (status === 'Completed') dispatch.route.status = 'Completed'
  const incident = data.incidents.find((item) => Number(item.incident_id) === Number(dispatch.incident_id))
  const unit = data.units.find((item) => Number(item.unit_id) === Number(dispatch.unit_id))
  if (incident) incident.status = status === 'Completed' ? 'Resolved' : status === 'En route' ? 'In Progress' : 'Assigned'
  if (unit && status === 'Completed') {
    unit.status = 'Available'
    if (incident) unit.current_node_id = incident.location_node_id
  }
  addDemoLog(data, DEFAULT_USER_ID, `Updated dispatch ${dispatch.dispatch_id} to ${status}`)
  addDemoNotification(data, 'Dispatch status updated', `Dispatch ${dispatch.dispatch_id} is now ${status.toLowerCase()}.`)
  writeDemoData(data)
  return dispatch
}

export const markDemoNotificationsRead = () => {
  if (!demoMode) return request('/notifications/read', { method: 'PATCH' })
  const data = readDemoData()
  data.notifications = (data.notifications || []).map((notification) => ({ ...notification, read: true }))
  writeDemoData(data)
  return data.notifications
}

export const compareDemoDispatchMethods = () => {
  const data = readDemoData()
  const optimizedStart = performance.now()
  const optimized = demoDispatchRecommendations()
  const optimizedAllocationMs = performance.now() - optimizedStart
  const availableUnits = data.units.filter((unit) => unit.status.toLowerCase() === 'available')
  const pending = data.incidents
    .filter((incident) => incident.status.toLowerCase() === 'pending')
    .sort((first, second) => prioritiesForEvaluation.indexOf(first.urgency_level) - prioritiesForEvaluation.indexOf(second.urgency_level))
  const remainingUnits = [...availableUnits]
  const baselineAssignments = []
  const baselineStart = performance.now()

  for (const incident of pending) {
    const demand = Number(incident.people_affected ?? 1)
    const unitIndex = remainingUnits.findIndex((unit) => Number(unit.capacity) >= demand
      && demoShortestPath(data, unit.current_node_id, incident.location_node_id))
    if (unitIndex < 0) continue
    const [unit] = remainingUnits.splice(unitIndex, 1)
    const path = demoShortestPath(data, unit.current_node_id, incident.location_node_id)
    baselineAssignments.push({ unitId: unit.unit_id, incidentId: incident.incident_id, distanceKm: path.distanceKm })
  }
  const baselineAllocationMs = performance.now() - baselineStart

  const totalDistance = (items) => items.reduce((sum, item) => sum + Number(item.distanceKm || 0), 0)
  const estimatedTravelMinutes = (items) => totalDistance(items) / 20 * 60
  const optimizedDistanceKm = totalDistance(optimized.assignments)
  const baselineDistanceKm = totalDistance(baselineAssignments)
  return {
    optimized: {
      assignmentCount: optimized.assignments.length,
      totalDistanceKm: optimizedDistanceKm,
      estimatedTravelMinutes: estimatedTravelMinutes(optimized.assignments),
      estimatedResponseMinutes: optimized.assignments.length ? estimatedTravelMinutes(optimized.assignments) / optimized.assignments.length : 0,
      allocationMs: optimizedAllocationMs,
    },
    baseline: {
      assignmentCount: baselineAssignments.length,
      totalDistanceKm: baselineDistanceKm,
      estimatedTravelMinutes: estimatedTravelMinutes(baselineAssignments),
      estimatedResponseMinutes: baselineAssignments.length ? estimatedTravelMinutes(baselineAssignments) / baselineAssignments.length : 0,
      allocationMs: baselineAllocationMs,
    },
    unassignedIncidentIds: optimized.unassignedIncidentIds,
    improvementPercent: baselineDistanceKm > 0
      ? ((baselineDistanceKm - optimizedDistanceKm) / baselineDistanceKm) * 100
      : 0,
    note: 'Baseline is simulated priority-first/first-feasible, not observed CDRRMO data. Travel estimates assume 20 km/h and are not field measurements.',
  }
}

export const resetDemoData = () => {
  demoMode = true
  writeDemoData(createDemoData())
}


export const getDispatchRecommendations = async () => {
<<<<<<< HEAD
  console.log('[Optimizer] Requesting live dispatch recommendations')
=======
  if (demoMode) {
    return demoDispatchRecommendations()
  }
>>>>>>> 2d0d079ecee48ae203fcbfaaf0a5b4f3b74ca029
  return request('/dispatches/recommendations')
}
