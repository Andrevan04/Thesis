const demoRouteScenarios = {
  '1->3': [
    { distanceKm: 2.228, condition: 'Passable', via: [], blockedByNetworkEdgeIds: [1, 2] },
    { distanceKm: 3.1163, condition: 'Passable', via: [[120.8015241, 14.8577607]], blockedByNetworkEdgeIds: [4, 6] },
    { distanceKm: 7.3576, condition: 'Impassable', via: [[120.8067873, 14.8618135]] },
  ],
  '2->5': [
    { distanceKm: 4.6077, condition: 'Passable', via: [], blockedByNetworkEdgeIds: [4] },
    { distanceKm: 5.881, condition: 'Passable', via: [[120.8058053, 14.8602915]], blockedByNetworkEdgeIds: [1, 2] },
    { distanceKm: 7.354, condition: 'Impassable', via: [[120.7999987, 14.8580466]] },
  ],
  '5->4': [
    { distanceKm: 4.5206, condition: 'Passable', via: [], blockedByNetworkEdgeIds: [5] },
    { distanceKm: 7.8679, condition: 'Passable', via: [[120.8009301, 14.8589653]], blockedByNetworkEdgeIds: [6, 7] },
    { distanceKm: 9.5402, condition: 'Impassable', via: [[120.8015241, 14.8577607]] },
  ],
}

const isNetworkEdgeImpassable = (roads, edgeId) => roads.some((road) => (
  String(road.edge_id ?? road.id ?? road.edgeId) === String(edgeId)
  && (road.condition === 'Impassable' || road.is_passable === false || road.isPassable === false)
))

export const getDemoRouteFixtures = (startNodeId, endNodeId, start, end, roads = []) => {
  const scenario = demoRouteScenarios[`${startNodeId}->${endNodeId}`]
  if (!scenario || !Array.isArray(start) || !Array.isArray(end)) return []

  return scenario.map(({ distanceKm, condition, via, blockedByNetworkEdgeIds = [] }, index) => {
    const from = { latitude: start[0], longitude: start[1] }
    const to = { latitude: end[0], longitude: end[1] }
    const geometryPositions = [
      [from.latitude, from.longitude],
      ...via.map(([longitude, latitude]) => [latitude, longitude]),
      [to.latitude, to.longitude],
    ]
    return {
      id: `demo-route-${startNodeId}-${endNodeId}-${index + 1}`,
      from_node_id: String(startNodeId),
      to_node_id: String(endNodeId),
      distanceKm,
      condition: blockedByNetworkEdgeIds.some((edgeId) => isNetworkEdgeImpassable(roads, edgeId))
        ? 'Impassable'
        : condition,
      demoRouteFixture: true,
      allowRouterGeometry: false,
      geometryIsSchematic: true,
      geometryPositions,
      from,
      to,
      viaCoordinates: via,
      blockedByNetworkEdgeIds,
    }
  })
}

export const getDemoRouteFixtureScenarios = () => demoRouteScenarios
