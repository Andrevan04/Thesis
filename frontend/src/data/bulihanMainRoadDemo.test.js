import assert from 'node:assert/strict'
import test from 'node:test'

import {
  BULIHAN_MAIN_ROAD_DEMO_SOURCE,
  bulihanMainRoadDemoEdges,
  bulihanMainRoadDemoNodes,
} from './bulihanMainRoadDemo.js'

test('Bulihan map demo contains only clearly labeled simulated main-road nodes and edges', () => {
  const nodeIds = new Set(bulihanMainRoadDemoNodes.map((node) => String(node.node_id)))
  const nodeById = new Map(bulihanMainRoadDemoNodes.map((node) => [String(node.node_id), node]))

  assert.ok(bulihanMainRoadDemoNodes.length > 1)
  assert.ok(bulihanMainRoadDemoEdges.length > 0)
  assert.ok(bulihanMainRoadDemoNodes.every((node) => (
    node.road_category === 'Main Road'
    && node.is_simulated
    && node.data_source === 'Simulated placeholder'
    && node.road_category_source === BULIHAN_MAIN_ROAD_DEMO_SOURCE
    && node.name.startsWith('Bulihan Main Road Junction ')
  )))
  assert.ok(bulihanMainRoadDemoEdges.every((edge) => (
    edge.road_category === 'Main Road'
    && edge.is_simulated
    && edge.distance_estimated
    && edge.data_source === 'Simulated placeholder'
    && edge.road_category_source === BULIHAN_MAIN_ROAD_DEMO_SOURCE
    && edge.distance_km > 0
    && nodeIds.has(String(edge.from_node_id))
    && nodeIds.has(String(edge.to_node_id))
    && edge.geometry_geojson.coordinates[0].every((coordinate, index) => (
      coordinate === [nodeById.get(String(edge.from_node_id)).longitude, nodeById.get(String(edge.from_node_id)).latitude][index]
    ))
    && edge.geometry_geojson.coordinates.at(-1).every((coordinate, index) => (
      coordinate === [nodeById.get(String(edge.to_node_id)).longitude, nodeById.get(String(edge.to_node_id)).latitude][index]
    ))
  )))
})
