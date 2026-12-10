import assert from 'node:assert/strict'
import test from 'node:test'

import { recommendDemoAssignments } from './demoDispatchAssignment.js'

test('recommendations exclude unverified incidents and keep unreachable incidents unassigned', () => {
  const result = recommendDemoAssignments(
    [{ unit_id: 1, name: 'Available unit', status: 'Available', capacity: 8 }],
    [
      { incident_id: 10, status: 'Pending', verification_status: 'Pending verification', people_affected: 2 },
      { incident_id: 11, status: 'Pending', verification_status: 'Verified', people_affected: 2 },
      { incident_id: 13, status: 'Pending', verification_status: 'Verified', people_affected: 2 },
      { incident_id: 12, status: 'Rejected', verification_status: 'Rejected', people_affected: 1 },
    ],
    (_unit, incident) => incident.incident_id === 11
      ? { distanceKm: 2, nodeIds: [1, 2], edgeIds: [3] }
      : null,
  )

  assert.deepEqual(result.assignments.map((assignment) => assignment.incidentId), ['11'])
  assert.deepEqual(result.unassignedIncidentIds, [13])
  assert.deepEqual(result.unassignedReasons, { 13: 'No passable route' })
})

test('reports why verified incidents cannot be assigned without inventing an unreachable route', () => {
  const incidents = [
    { incident_id: 20, status: 'Pending', verification_status: 'Verified', people_affected: 4 },
    { incident_id: 21, status: 'Pending', verification_status: 'Verified', people_affected: 9 },
  ]
  const noUnits = recommendDemoAssignments([], incidents, () => null)
  const infeasibleRoutes = recommendDemoAssignments(
    [{ unit_id: 1, status: 'Available', capacity: 5 }],
    incidents,
    (_unit, incident) => incident.incident_id === 20
      ? null
      : { distanceKm: 1, nodeIds: [1, 2], edgeIds: [1] },
  )

  assert.deepEqual(noUnits.unassignedIncidentIds, [20, 21])
  assert.deepEqual(noUnits.unassignedReasons, { 20: 'No available unit', 21: 'No available unit' })
  assert.deepEqual(infeasibleRoutes.unassignedIncidentIds, [20, 21])
  assert.deepEqual(infeasibleRoutes.unassignedReasons, { 20: 'No passable route', 21: 'Capacity too small' })
  assert.deepEqual(infeasibleRoutes.assignments, [])
})

test('lists excess verified incidents when available units run out', () => {
  const result = recommendDemoAssignments(
    [{ unit_id: 1, status: 'Available', capacity: 8 }],
    [
      { incident_id: 30, status: 'Pending', verification_status: 'Verified', people_affected: 2 },
      { incident_id: 31, status: 'Pending', verification_status: 'Verified', people_affected: 2 },
    ],
    (_unit, incident) => ({ distanceKm: incident.incident_id, nodeIds: [1, 2], edgeIds: [1] }),
  )

  assert.equal(result.assignments.length, 1)
  assert.deepEqual(result.unassignedIncidentIds, [31])
  assert.deepEqual(result.unassignedReasons, { 31: 'No available unit' })
})
