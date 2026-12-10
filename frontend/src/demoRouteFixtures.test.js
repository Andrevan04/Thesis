import assert from 'node:assert/strict'
import test from 'node:test'

import { getDemoRouteFixtureScenarios, getDemoRouteFixtures } from './demoRouteFixtures.js'
import { getMapRouteOptions } from './routeOptimization.js'

test('demo scenarios provide a connected shortest, longer, and blocked route for each assigned map', () => {
  for (const [nodePair, scenario] of Object.entries(getDemoRouteFixtureScenarios())) {
    const [startNodeId, endNodeId] = nodePair.split('->')
    const fixtures = getDemoRouteFixtures(startNodeId, endNodeId, [14.84, 120.81], [14.85, 120.82])
    const routes = getMapRouteOptions(fixtures, startNodeId, endNodeId)

    assert.deepEqual(routes.recommended.nodeIds, [startNodeId, endNodeId])
    assert.deepEqual(routes.passable.nodeIds, [startNodeId, endNodeId])
    assert.deepEqual(routes.impassable.nodeIds, [startNodeId, endNodeId])
    assert.equal(routes.recommended.distanceKm, scenario[0].distanceKm)
    assert.equal(routes.passable.distanceKm, scenario[1].distanceKm)
    assert.equal(routes.impassable.distanceKm, scenario[2].distanceKm)
    assert.ok(routes.passable.distanceKm > routes.recommended.distanceKm)
    assert.notDeepEqual(routes.recommended.edgeIds, routes.passable.edgeIds)
    assert.equal(fixtures.find((road) => road.id === routes.impassable.blockedEdgeId).condition, 'Impassable')
    assert.ok(fixtures.every((road) => !road.allowRouterGeometry && road.geometryIsSchematic && road.demoRouteFixture))
    assert.ok(fixtures.every((road) => road.geometryPositions.length >= 2))
  }
})

test('demo route fixtures make dispatch recommendations use the displayed shortest distance', () => {
  for (const [nodePair, scenario] of Object.entries(getDemoRouteFixtureScenarios())) {
    const [startNodeId, endNodeId] = nodePair.split('->')
    const fixtures = getDemoRouteFixtures(startNodeId, endNodeId, [14.84, 120.81], [14.85, 120.82])

    assert.equal(getMapRouteOptions(fixtures, startNodeId, endNodeId).recommended.distanceKm, scenario[0].distanceKm)
  }
})

test('marking a scenario road impassable reroutes through the longer passable alternative', () => {
  for (const [nodePair, scenario] of Object.entries(getDemoRouteFixtureScenarios())) {
    const [startNodeId, endNodeId] = nodePair.split('->')
    const blockedNetworkEdgeId = scenario[0].blockedByNetworkEdgeIds[0]
    const coordinates = [[14.84, 120.81], [14.85, 120.82]]
    const blockedFixtures = getDemoRouteFixtures(
      startNodeId,
      endNodeId,
      ...coordinates,
      [{ edge_id: blockedNetworkEdgeId, is_passable: false }],
    )
    const rerouted = getMapRouteOptions(blockedFixtures, startNodeId, endNodeId)

    assert.equal(rerouted.recommended.distanceKm, scenario[1].distanceKm)
    assert.equal(rerouted.passable, null)
    assert.equal(rerouted.impassable.distanceKm, scenario[0].distanceKm)

    const restoredFixtures = getDemoRouteFixtures(
      startNodeId,
      endNodeId,
      ...coordinates,
      [{ edge_id: blockedNetworkEdgeId, is_passable: true }],
    )
    assert.equal(
      getMapRouteOptions(restoredFixtures, startNodeId, endNodeId).recommended.distanceKm,
      scenario[0].distanceKm,
    )
  }
})

test('demo fixtures preserve schematic waypoints and reject unknown node pairs', () => {
  const fixtures = getDemoRouteFixtures(2, 5, [14.83, 120.82], [14.84, 120.85])

  assert.equal(fixtures[0].viaCoordinates.length, 0)
  assert.deepEqual(fixtures[1].viaCoordinates, [[120.8058053, 14.8602915]])
  assert.deepEqual(fixtures[1].geometryPositions, [
    [14.83, 120.82],
    [14.8602915, 120.8058053],
    [14.84, 120.85],
  ])
  assert.deepEqual(fixtures[2].viaCoordinates, [[120.7999987, 14.8580466]])
  assert.deepEqual(getDemoRouteFixtures(3, 5, [14.85, 120.81], [14.84, 120.85]), [])
})
