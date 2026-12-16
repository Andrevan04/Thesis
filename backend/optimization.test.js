const assert = require('node:assert/strict')
const test = require('node:test')
const {
  createRoadGraph,
  shortestPath,
  optimalAssignment,
  routeAffectedByEdge,
  routeProposalMatchesCurrentPath,
  recommendReplacement,
  recommendAssignments,
} = require('./optimization')

test('shortest path avoids impassable edges and returns the node path', () => {
  const graph = createRoadGraph(
    [
      { node_id: 1, latitude: 0, longitude: 0 },
      { node_id: 2, latitude: 0, longitude: 1 },
      { node_id: 3, latitude: 0, longitude: 2 },
    ],
    [
      { edge_id: 1, from_node_id: 1, to_node_id: 3, is_passable: false, distance_km: 1 },
      { edge_id: 2, from_node_id: 1, to_node_id: 2, is_passable: true, distance_km: 2 },
      { edge_id: 3, from_node_id: 2, to_node_id: 3, is_passable: true, distance_km: 2 },
    ],
  )

  assert.deepEqual(shortestPath(graph, 1, 3), { distanceKm: 4, nodeIds: [1, 2, 3], edgeIds: [2, 3] })
  assert.equal(shortestPath(graph, 3, 1), null)
})

test('Hungarian assignment beats greedy pairing on a non-greedy cost matrix', () => {
  const pairs = optimalAssignment([[1, 2], [2, 100]])
  const total = pairs.reduce((sum, [unit, incident]) => sum + [[1, 2], [2, 100]][unit][incident], 0)

  assert.deepEqual(pairs, [[0, 1], [1, 0]])
  assert.equal(total, 4)
})

test('road graph uses imported edge distance when present', () => {
  const graph = createRoadGraph(
    [
      { node_id: 1, latitude: 0, longitude: 0 },
      { node_id: 2, latitude: 0, longitude: 1 },
    ],
    [{ edge_id: 1, from_node_id: 1, to_node_id: 2, is_passable: true, distance_km: 3.25 }],
  )

  assert.equal(shortestPath(graph, 1, 2).distanceKm, 3.25)
})

test('road graph rejects passable edges without a measured distance weight', () => {
  assert.throws(
    () => createRoadGraph(
      [
        { node_id: 1, latitude: 0, longitude: 0 },
        { node_id: 2, latitude: 0, longitude: 1 },
      ],
      [{ edge_id: 4, from_node_id: 1, to_node_id: 2, is_passable: true }],
    ),
    (error) => error.code === 'MISSING_EDGE_WEIGHTS',
  )
})

test('road graph excludes unknown edges from routing', () => {
  const graph = createRoadGraph(
    [
      { node_id: 1, latitude: 0, longitude: 0 },
      { node_id: 2, latitude: 0, longitude: 1 },
    ],
    [{ edge_id: 4, from_node_id: 1, to_node_id: 2, is_passable: null, distance_km: 1 }],
  )

  assert.equal(shortestPath(graph, 1, 2), null)
})

test('route impact detection targets changed-edge routes and legacy paths', () => {
  assert.equal(routeAffectedByEdge({ edge_ids: [2, 5], status: 'Active' }, 5), true)
  assert.equal(routeAffectedByEdge({ edge_ids: [2, 5], status: 'Active' }, 3), false)
  assert.equal(routeAffectedByEdge({ edge_ids: [], status: 'Active' }, 3), true)
  assert.equal(routeAffectedByEdge({ edge_ids: [], status: 'Unreachable' }, 3), true)
})

test('route proposals are current only when the reviewed route still matches the live graph', () => {
  const path = { distanceKm: 2, nodeIds: [1, 2], edgeIds: [3] }
  const proposal = {
    route_status: 'Active',
    total_distance: 2,
    node_ids: [1, 2],
    edge_ids: [3],
  }

  assert.equal(routeProposalMatchesCurrentPath(proposal, path), true)
  assert.equal(routeProposalMatchesCurrentPath({ ...proposal, edge_ids: [4] }, path), false)
  assert.equal(routeProposalMatchesCurrentPath({ ...proposal, route_status: 'Unreachable' }, path), false)
  assert.equal(routeProposalMatchesCurrentPath({ ...proposal, route_status: 'Unreachable' }, null), true)
  assert.equal(routeProposalMatchesCurrentPath(proposal, null), false)
})

test('replacement recommendations exclude unavailable, undersized, and unreachable units', () => {
  const result = recommendReplacement({
    excludedUnitId: 1,
    incident: { location_node_id: 4, people_affected: 6 },
    units: [
      { unit_id: 1, current_node_id: 1, capacity: 10, status: 'Unavailable' },
      { unit_id: 2, current_node_id: 2, capacity: 5, status: 'Available' },
      { unit_id: 3, current_node_id: 3, capacity: 8, status: 'Available' },
      { unit_id: 4, current_node_id: 1, capacity: 8, status: 'Available' },
    ],
    nodes: [1, 2, 3, 4].map((node_id) => ({ node_id })),
    edges: [
      { edge_id: 1, from_node_id: 2, to_node_id: 4, is_passable: true, distance_km: 1 },
      { edge_id: 2, from_node_id: 3, to_node_id: 4, is_passable: true, distance_km: 3 },
    ],
  })

  assert.equal(result.unit.unit_id, 3)
  assert.deepEqual(result.path, { distanceKm: 3, nodeIds: [3, 4], edgeIds: [2] })
})

test('replacement recommendations return null when no available unit has a feasible route', () => {
  const result = recommendReplacement({
    excludedUnitId: 1,
    incident: { location_node_id: 2, people_affected: 7 },
    units: [{ unit_id: 2, current_node_id: 1, capacity: 6, status: 'Available' }],
    nodes: [{ node_id: 1 }, { node_id: 2 }],
    edges: [{ edge_id: 1, from_node_id: 1, to_node_id: 2, is_passable: null, distance_km: 1 }],
  })

  assert.equal(result, null)
})

test('recommendations omit incidents with no passable or capacity-feasible match', () => {
  const result = recommendAssignments({
    units: [{ unit_id: 1, current_node_id: 1, capacity: 2, status: 'Available' }],
    incidents: [
      { incident_id: 10, location_node_id: 2, people_affected: 3, urgency_level: 'High', status: 'Pending' },
      { incident_id: 11, location_node_id: 3, people_affected: 1, urgency_level: 'Medium', status: 'Pending' },
    ],
    nodes: [
      { node_id: 1, latitude: 0, longitude: 0 },
      { node_id: 2, latitude: 0, longitude: 1 },
      { node_id: 3, latitude: 0, longitude: 2 },
    ],
    edges: [{ edge_id: 1, from_node_id: 1, to_node_id: 3, is_passable: true, distance_km: 5 }],
  })

  assert.deepEqual(result.assignments.map((item) => item.incidentId), [11])
  assert.deepEqual(result.unassignedIncidentIds, [10])
  assert.deepEqual(result.unassignedReasons, { 10: 'Capacity too small' })
  assert.deepEqual(result.assignments[0].nodeIds, [1, 3])
})

test('unassigned recommendations explain when no unit is available or no passable route exists', () => {
  const incidents = [
    { incident_id: 20, location_node_id: 2, people_affected: 2, status: 'Pending' },
    { incident_id: 21, location_node_id: 3, people_affected: 2, status: 'Pending' },
  ]
  const nodes = [{ node_id: 1 }, { node_id: 2 }, { node_id: 3 }]
  const noUnits = recommendAssignments({ units: [], incidents, nodes, edges: [] })
  const noRoutes = recommendAssignments({
    units: [{ unit_id: 1, current_node_id: 1, capacity: 4, status: 'Available' }],
    incidents,
    nodes,
    edges: [],
  })

  assert.deepEqual(noUnits.unassignedIncidentIds, [20, 21])
  assert.deepEqual(noUnits.unassignedReasons, { 20: 'No available unit', 21: 'No available unit' })
  assert.deepEqual(noRoutes.unassignedIncidentIds, [20, 21])
  assert.deepEqual(noRoutes.unassignedReasons, { 20: 'No passable route', 21: 'No passable route' })
})

test('one available unit receives one of two feasible incidents and lists the other as unassigned', () => {
  const result = recommendAssignments({
    units: [{ unit_id: 1, current_node_id: 1, capacity: 8, status: 'Available' }],
    incidents: [
      { incident_id: 30, location_node_id: 2, people_affected: 2, status: 'Pending' },
      { incident_id: 31, location_node_id: 3, people_affected: 2, status: 'Pending' },
    ],
    nodes: [{ node_id: 1 }, { node_id: 2 }, { node_id: 3 }],
    edges: [
      { edge_id: 1, from_node_id: 1, to_node_id: 2, is_passable: true, distance_km: 1 },
      { edge_id: 2, from_node_id: 1, to_node_id: 3, is_passable: true, distance_km: 2 },
    ],
  })

  assert.deepEqual(result.assignments.map((item) => item.incidentId), [30])
  assert.deepEqual(result.unassignedIncidentIds, [31])
  assert.deepEqual(result.unassignedReasons, { 31: 'No available unit' })
})

test('recommendations use an available unit at the incident node with zero distance', () => {
  const result = recommendAssignments({
    units: [
      { unit_id: 2, current_node_id: 5, capacity: 8, status: 'Deployed' },
      { unit_id: 3, current_node_id: 5, capacity: 8, status: 'Available' },
    ],
    incidents: [{ incident_id: 3, location_node_id: 5, people_affected: 2, urgency_level: 'Medium', status: 'Pending' }],
    nodes: [{ node_id: 5, latitude: 0, longitude: 0 }],
    edges: [],
  })

  assert.equal(result.assignments.length, 1)
  assert.equal(result.assignments[0].unitId, 3)
  assert.equal(result.assignments[0].distanceKm, 0)
})