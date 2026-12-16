import munkres from 'munkres-js'

const UNREACHABLE_COST = 1e12

const capacityAllows = (unit, incident) => {
  const capacity = Number(unit.capacity)
  const demand = Number(incident.people_affected ?? incident.affected_residents ?? 1)
  return !Number.isFinite(capacity) || !Number.isFinite(demand) || capacity >= demand
}

export const recommendDemoAssignments = (
  units,
  incidents,
  findPath,
) => {
  const availableUnits = units
    .filter((unit) => String(unit.status).toLowerCase() === 'available')
    .sort((first, second) => Number(first.unit_id) - Number(second.unit_id))
  const eligibleIncidents = incidents.filter((incident) => (
    String(incident.status).toLowerCase() === 'pending'
    && String(incident.verification_status ?? incident.verificationStatus).toLowerCase() === 'verified'
  ))
  const paths = availableUnits.map((unit) => eligibleIncidents.map((incident) => {
    const path = findPath(unit, incident)
    return path && capacityAllows(unit, incident) ? path : null
  }))
  const costs = paths.map((unitPaths) => unitPaths.map((path) => path?.distanceKm ?? UNREACHABLE_COST))
  const pairs = costs.length && costs[0]?.length ? munkres(costs) : []
  const assignments = pairs.flatMap(([unitIndex, incidentIndex]) => {
    const path = paths[unitIndex]?.[incidentIndex]
    if (!path || costs[unitIndex][incidentIndex] >= UNREACHABLE_COST) return []
    const unit = availableUnits[unitIndex]
    const incident = eligibleIncidents[incidentIndex]
    return [{
      unitId: String(unit.unit_id),
      incidentId: String(incident.incident_id),
      unitName: unit.name || unit.unit_name || `Rescue Unit ${unit.unit_id}`,
      incidentLabel: incident.barangay || `Node ${incident.location_node_id}`,
      priority: incident.urgency_level,
      distanceKm: path.distanceKm,
      nodeIds: path.nodeIds,
      edgeIds: path.edgeIds,
    }]
  })

  const assignedIncidentIds = new Set(assignments.map((assignment) => assignment.incidentId))
  const assignedUnitIds = new Set(assignments.map((assignment) => assignment.unitId))
  const remainingUnits = availableUnits.filter((unit) => !assignedUnitIds.has(String(unit.unit_id)))
  const unassignedIncidents = eligibleIncidents.filter((incident) => !assignedIncidentIds.has(String(incident.incident_id)))
  const unassignedReasons = Object.fromEntries(unassignedIncidents.map((incident) => {
    const incidentIndex = eligibleIncidents.indexOf(incident)
    const capacityEligibleUnits = availableUnits.filter((unit) => capacityAllows(unit, incident))
    const reachableCapacityEligibleUnits = capacityEligibleUnits.filter((unit) => (
      Boolean(paths[availableUnits.indexOf(unit)]?.[incidentIndex])
    ))
    const reason = !availableUnits.length
      ? 'No available unit'
      : !capacityEligibleUnits.length
        ? 'Capacity too small'
        : !reachableCapacityEligibleUnits.length
          ? 'No passable route'
          : !remainingUnits.some((unit) => capacityAllows(unit, incident))
            ? 'No available unit'
            : 'No passable route'
    return [String(incident.incident_id), reason]
  }))

  return {
    assignments,
    unassignedIncidentIds: unassignedIncidents.map((incident) => Number(incident.incident_id)),
    unassignedReasons,
  }
}
