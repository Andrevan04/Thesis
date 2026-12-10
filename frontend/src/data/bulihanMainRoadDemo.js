export const BULIHAN_MAIN_ROAD_DEMO_SOURCE = 'Bulihan Standard Map.pdf'
const DEMO_PLACEHOLDER_SOURCE = 'Simulated placeholder'

export const bulihanMainRoadDemoNodes = [
  { node_id: 1, name: 'Bulihan Main Road Junction 1', node_type: 'Main road junction', latitude: 14.8580466, longitude: 120.7999987 },
  { node_id: 2, name: 'Bulihan Main Road Junction 2', node_type: 'Main road junction', latitude: 14.8589653, longitude: 120.8009301 },
  { node_id: 3, name: 'Bulihan Main Road Junction 3', node_type: 'Main road junction', latitude: 14.8602915, longitude: 120.8058053 },
  { node_id: 4, name: 'Bulihan Main Road Junction 4', node_type: 'Main road junction', latitude: 14.8609921, longitude: 120.8058679 },
  { node_id: 5, name: 'Bulihan Main Road Junction 5', node_type: 'Main road junction', latitude: 14.8618135, longitude: 120.8067873 },
  { node_id: 6, name: 'Bulihan Main Road Junction 6', node_type: 'Main road junction', latitude: 14.8577607, longitude: 120.8015241 },
  { node_id: 7, name: 'Bulihan Main Road Junction 7', node_type: 'Main road junction', latitude: 14.8620758, longitude: 120.8065568 },
].map((node) => ({
  ...node,
  road_category: 'Main Road',
  data_source: DEMO_PLACEHOLDER_SOURCE,
  road_category_source: BULIHAN_MAIN_ROAD_DEMO_SOURCE,
  is_simulated: true,
}))

const nodeById = new Map(bulihanMainRoadDemoNodes.map((node) => [node.node_id, node]))

export const bulihanMainRoadDemoEdges = [
  { edge_id: 1, from_node_id: 1, to_node_id: 2, distance_km: 1.6731, is_passable: true },
  { edge_id: 2, from_node_id: 2, to_node_id: 3, distance_km: 3.8961, is_passable: true },
  { edge_id: 3, from_node_id: 3, to_node_id: 4, distance_km: 8.3789, is_passable: false },
  { edge_id: 4, from_node_id: 2, to_node_id: 5, distance_km: 4.6077, is_passable: true },
  { edge_id: 5, from_node_id: 5, to_node_id: 4, distance_km: 4.5206, is_passable: true },
  { edge_id: 6, from_node_id: 5, to_node_id: 6, distance_km: 2.938, is_passable: true },
  { edge_id: 7, from_node_id: 6, to_node_id: 4, distance_km: 6.286, is_passable: true },
  { edge_id: 8, from_node_id: 5, to_node_id: 7, distance_km: 5.8187, is_passable: true },
  { edge_id: 9, from_node_id: 7, to_node_id: 4, distance_km: 9.1667, is_passable: false },
].map((edge) => ({
  ...edge,
  name: `Bulihan Main Road Segment ${edge.edge_id}`,
  road_category: 'Main Road',
  data_source: DEMO_PLACEHOLDER_SOURCE,
  road_category_source: BULIHAN_MAIN_ROAD_DEMO_SOURCE,
  distance_estimated: true,
  is_simulated: true,
  geometry_is_schematic: true,
  geometry_geojson: {
    type: 'LineString',
    coordinates: [
      [nodeById.get(edge.from_node_id).longitude, nodeById.get(edge.from_node_id).latitude],
      [nodeById.get(edge.to_node_id).longitude, nodeById.get(edge.to_node_id).latitude],
    ],
  },
}))
