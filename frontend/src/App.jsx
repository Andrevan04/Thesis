import { useEffect, useMemo, useRef, useState } from 'react'
import { MapContainer, TileLayer, CircleMarker, Popup, Polyline, Polygon, Tooltip, Pane, useMap } from 'react-leaflet'
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Bell,
  Camera,
  Check,
  ClipboardList,
  Clock3,
  Filter,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Plus,
  RefreshCw,
  Route,
  Search,
  ShieldAlert,
  Truck,
  Users,
  X,
} from 'lucide-react'

import 'leaflet/dist/leaflet.css'
import './App.css'
import * as api from './api'
import { demoBarangays } from './data/barangays'
import { BULIHAN_BOUNDARY_STATUS, bulihanApproximateBoundary } from './data/bulihanBoundary'
import { getDemoRouteFixtures } from './demoRouteFixtures'
import { removeOverlappingRouteSegments } from './routeOverlap'
import { getMapRouteOptions as optimizeMapRoutes } from './routeOptimization'

const mapCenter = [14.859, 120.803]
const priorities = ['Critical', 'High', 'Medium', 'Low']
const recommendedRouteColor = '#db8b32'
const routeAlgorithmLabel = 'Dijkstra shortest-path search'
const assignmentAlgorithmLabel = 'Hungarian assignment optimization'
const fieldResponderRole = 'Dispatcher'
const presentationMode = import.meta.env.VITE_DEMO_MODE === 'true'
const rolePages = {
  Coordinator: ['overview', 'incidents', 'barangays', 'roads', 'units', 'dispatches', 'logs'],
  'Barangay personnel': ['overview', 'incidents', 'roads'],
  [fieldResponderRole]: ['overview', 'dispatches', 'roads', 'units'],
  Administrator: ['overview', 'users', 'logs'],
  'Super Administrator': ['overview', 'incidents', 'barangays', 'roads', 'units', 'dispatches', 'logs', 'users'],
}
const managedStaffRoles = ['Barangay personnel', 'Coordinator', 'Dispatcher', 'Administrator']
const initialDemoUsers = [
  { id: '1', name: 'Mara Cruz', email: 'coordinator@cdrrmo.malolos.gov.ph', role: 'Coordinator', active: true },
  { id: '2', name: 'Rico Santos', email: 'responder@cdrrmo.malolos.gov.ph', role: fieldResponderRole, unitId: '2', active: true },
  { id: '3', name: 'Lia Mendoza', email: 'admin@cdrrmo.malolos.gov.ph', role: 'Administrator', active: true },
  { id: '4', name: 'Sofia Reyes', email: 'dispatcher1@cdrrmo.malolos.gov.ph', role: fieldResponderRole, unitId: '1', active: true },
  { id: '5', name: 'Miguel Dela Cruz', email: 'dispatcher3@cdrrmo.malolos.gov.ph', role: fieldResponderRole, unitId: '3', active: true },
  { id: '6', name: 'Ana Bautista', email: 'dispatcher4@cdrrmo.malolos.gov.ph', role: fieldResponderRole, unitId: '4', active: true },
  { id: '7', name: 'Dina Lopez', email: 'barangay.personnel@cdrrmo.malolos.gov.ph', role: 'Barangay personnel', active: true },
]

const loadLocalJson = (key, fallback) => {
  try {
    return JSON.parse(window.localStorage.getItem(key)) ?? fallback
  } catch {
    return fallback
  }
}

const loadDemoUsers = () => {
  const savedUsers = loadLocalJson('flood-dispatch-demo-users', [])
  const savedById = new Map(savedUsers.map((user) => [String(user.id), user]))
  const seededIds = new Set(initialDemoUsers.map((user) => user.id))
  const seededUsers = initialDemoUsers.map((user) => {
    const savedUser = savedById.get(user.id)
    return {
      ...user,
      ...savedUser,
      role: user.role,
      ...(user.unitId ? { unitId: user.unitId } : {}),
    }
  })
  return [
    ...seededUsers,
    ...savedUsers.filter((user) => !seededIds.has(String(user.id))).map((user) => ({
      ...user,
      role: ['Field Responder', 'Field Responder / Dispatcher'].includes(user.role) ? fieldResponderRole : user.role,
    })),
  ]
}

function MapResizeHandler({ active }) {
  const map = useMap()

  useEffect(() => {
    if (!active) return undefined
    const timer = window.setTimeout(() => map.invalidateSize(), 120)
    return () => window.clearTimeout(timer)
  }, [active, map])

  return null
}

function MapViewport({ positions }) {
  const map = useMap()

  useEffect(() => {
    if (!positions.length) return
    if (positions.length === 1) {
      map.setView(positions[0], 13)
      return
    }
    map.fitBounds(positions, { padding: [36, 36], maxZoom: 13 })
  }, [map, positions])

  return null
}

function StatusPill({ children, tone = '' }) {
  return <span className={`status-pill ${tone}`}>{children}</span>
}

function formatShortDateTime(value) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date)
}

function StaffCameraCapture({ photo, onCapture }) {
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const [cameraReady, setCameraReady] = useState(false)
  const [cameraError, setCameraError] = useState('')

  useEffect(() => {
    let active = true
    const startCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Camera access requires HTTPS or localhost. Open the secure site and allow camera access.')
        return
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
        if (!active) {
          stream.getTracks().forEach((track) => track.stop())
          return
        }
        streamRef.current = stream
        videoRef.current.srcObject = stream
        await videoRef.current.play()
        setCameraReady(true)
      } catch {
        setCameraError('Allow camera access in browser settings, then reopen this report form.')
      }
    }

    startCamera()
    return () => {
      active = false
      streamRef.current?.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
  }, [])

  const capture = () => {
    const video = videoRef.current
    if (!video?.videoWidth || !video.videoHeight) {
      setCameraError('The camera is not ready yet. Wait for the preview and try again.')
      return
    }
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 1280 / video.videoWidth, 960 / video.videoHeight)
    canvas.width = Math.round(video.videoWidth * scale)
    canvas.height = Math.round(video.videoHeight * scale)
    const context = canvas.getContext('2d')
    if (!context) {
      setCameraError('This browser could not capture a photo. Try a supported mobile browser.')
      return
    }
    context.drawImage(video, 0, 0, canvas.width, canvas.height)
    const photoDataUrl = canvas.toDataURL('image/jpeg', 0.78)
    if (photoDataUrl.length > 5_500_000) {
      setCameraError('That photo is too large to upload. Move closer and capture it again.')
      return
    }
    setCameraError('')
    onCapture(photoDataUrl)
  }

  return <div className="staff-camera">
    {photo ? <img src={photo} alt="Captured report photo" /> : <video ref={videoRef} autoPlay playsInline muted aria-label="Live camera preview" />}
    <div><button className="button-secondary" type="button" disabled={!cameraReady} onClick={capture}><Camera size={15} /> {photo ? 'Retake photo' : cameraReady ? 'Take photo' : 'Starting camera…'}</button>{photo && <span>Camera photo attached</span>}</div>
    {cameraError && <p role="alert">{cameraError}</p>}
  </div>
}

function App() {
  const [incidents, setIncidents] = useState([])
  const [units, setUnits] = useState([])
  const [roads, setRoads] = useState([])
  const [nodes, setNodes] = useState([])
  const [logs, setLogs] = useState([])
  const [notifications, setNotifications] = useState([])
  const [dispatches, setDispatches] = useState([])
  const [roadReports, setRoadReports] = useState([])
  const [routeProposals, setRouteProposals] = useState([])
  const [recommendations, setRecommendations] = useState([])
  const [activePage, setActivePage] = useState('overview')
  const [selectedOverviewDispatchId, setSelectedOverviewDispatchId] = useState('')
  const [selectedDispatchMapId, setSelectedDispatchMapId] = useState('')
  const [selectedAssignedDispatchId, setSelectedAssignedDispatchId] = useState('')
  const [demoUsers, setDemoUsers] = useState(loadDemoUsers)
  const [demoActiveUserId, setDemoActiveUserId] = useState(() => loadLocalJson('flood-dispatch-active-user', '1'))
  const [currentStaff, setCurrentStaff] = useState(null)
  const [staffUsers, setStaffUsers] = useState([])
  const [newStaffRole, setNewStaffRole] = useState('Barangay personnel')
  const [staffSearch, setStaffSearch] = useState('')
  const [staffStatusFilter, setStaffStatusFilter] = useState('All accounts')
  const [editingStaffUser, setEditingStaffUser] = useState(null)
  const [staffProfileSaving, setStaffProfileSaving] = useState(false)
  const [authChecked, setAuthChecked] = useState(presentationMode)
  const [isAuthenticated, setIsAuthenticated] = useState(() => presentationMode && Boolean(loadLocalJson('flood-dispatch-demo-session', null)))
  const [loginUsername, setLoginUsername] = useState('')
  const [loginPassword, setLoginPassword] = useState('')
  const [loginError, setLoginError] = useState('')
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [isDemoMode, setIsDemoMode] = useState(false)
  const [search, setSearch] = useState('')
  const [priorityFilter, setPriorityFilter] = useState('All priorities')
  const [barangaySearch, setBarangaySearch] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [modal, setModal] = useState(false)
  const [incidentPhoto, setIncidentPhoto] = useState('')
  const [roadReportModal, setRoadReportModal] = useState(false)
  const [roadReportPhoto, setRoadReportPhoto] = useState('')
  const [roadReportSubmitting, setRoadReportSubmitting] = useState(false)
  const [incidentSubmitting, setIncidentSubmitting] = useState(false)
  const [dispatchSubmitting, setDispatchSubmitting] = useState(false)

  const refresh = async () => {
    setLoading(true)
    try {
      const data = await api.loadDashboard(presentationMode ? undefined : currentStaff?.role)
      setIncidents(data.incidents)
      setUnits(data.units)
      setRoads(data.roads)
      setNodes(data.nodes)
      setLogs(data.logs)
      setNotifications(data.notifications || [])
      setDispatches(data.plans)
      setRoadReports(data.roadReports || [])
      setRouteProposals(data.routeProposals || [])
      setIsDemoMode(data.source === 'demo')
      setError(data.source === 'demo' ? '' : data.errors.length ? `Unavailable routes: ${data.errors.join('; ')}` : '')
      return data
    } catch (loadError) {
      setError(loadError.message || 'Could not load API data')
      setNotice('Unable to load data. Check the backend service and API response format.')
      return null
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (presentationMode) return undefined
    let active = true
    api.getStaffSession()
      .then((user) => {
        if (!active) return
        setCurrentStaff(user)
        setIsAuthenticated(true)
      })
      .catch((sessionError) => {
        if (!active) return
        if (!sessionError.message.includes('sign-in is required') && !sessionError.message.includes('session expired')) {
          setLoginError(sessionError.message || 'Could not check the staff session.')
        }
      })
      .finally(() => {
        if (active) setAuthChecked(true)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!authChecked || !isAuthenticated) return undefined
    const timer = window.setTimeout(() => refresh(), 0)
    return () => window.clearTimeout(timer)
  }, [authChecked, isAuthenticated, currentStaff])

  useEffect(() => {
    if (!notice) return undefined
    const timeout = window.setTimeout(() => setNotice(''), 3500)
    return () => window.clearTimeout(timeout)
  }, [notice])

  useEffect(() => {
    if (presentationMode) window.localStorage.setItem('flood-dispatch-demo-users', JSON.stringify(demoUsers))
  }, [demoUsers])

  useEffect(() => {
    if (presentationMode) window.localStorage.setItem('flood-dispatch-active-user', JSON.stringify(demoActiveUserId))
  }, [demoActiveUserId])

  const visibleIncidents = useMemo(() => {
    const query = search.toLowerCase()
    return incidents.filter((incident) => {
      const matchesQuery = `${incident.id} ${incident.barangay} ${incident.locationNodeName} ${incident.locationNodeId}`.toLowerCase().includes(query)
      return matchesQuery && (priorityFilter === 'All priorities' || incident.priority === priorityFilter)
    })
  }, [incidents, priorityFilter, search])
  const visibleStaffUsers = useMemo(() => {
    const query = staffSearch.trim().toLowerCase()
    return staffUsers.filter((user) => {
      const matchesQuery = `${user.full_name} ${user.username} ${user.role}`.toLowerCase().includes(query)
      const matchesStatus = staffStatusFilter === 'All accounts'
        || (staffStatusFilter === 'Active' ? user.is_active : !user.is_active)
      return matchesQuery && matchesStatus
    })
  }, [staffSearch, staffStatusFilter, staffUsers])

  const openIncidents = incidents.filter((incident) => !['Resolved', 'Completed'].includes(incident.status)).length
  const availableUnits = units.filter((unit) => unit.status.toLowerCase() === 'available').length
  const blockedRoads = roads.filter((road) => road.condition === 'Impassable').length
  const activeUser = presentationMode
    ? demoUsers.find((user) => user.id === String(demoActiveUserId)) || demoUsers[0]
    : currentStaff
  const activeDemoUsers = demoUsers.filter((user) => user.active !== false)
<<<<<<< HEAD
  const activeRole = activeUser?.role || 'Coordinator'

  const getEdgeIdsFromPath = (path = []) => {
    const edgeIds = []

    for (let i = 0; i < path.length - 1; i++) {
      const fromNodeId = String(path[i])
      const toNodeId = String(path[i + 1])

      const edge = roads.find((road) =>
        (String(road.fromNodeId ?? road.from_node_id) === fromNodeId &&
          String(road.toNodeId ?? road.to_node_id) === toNodeId) ||
        (String(road.fromNodeId ?? road.from_node_id) === toNodeId &&
          String(road.toNodeId ?? road.to_node_id) === fromNodeId)
      )

      if (edge) {
        edgeIds.push(edge.id ?? edge.edgeId ?? edge.edge_id)
      }
    }

    return edgeIds
  }



  const highlightedEdgeIds = [
    ...recommendations.flatMap((recommendation) =>
      recommendation.assignments.flatMap((assignment) =>
        assignment.edgeIds ??
        getEdgeIdsFromPath(assignment.nodeIds ?? assignment.path ?? [])
      )
    ),
    ...dispatches.flatMap((dispatch) =>
      dispatch.assignments.flatMap((assignment) =>
        assignment.edgeIds ??
        getEdgeIdsFromPath(assignment.nodeIds ?? assignment.path ?? [])
      )
    ),
  ]









=======
  const activeRole = activeUser?.role || ''
  const canCoordinate = ['Coordinator', 'Super Administrator'].includes(activeRole)
  const canManageAccounts = ['Administrator', 'Super Administrator'].includes(activeRole)
  const activeUserId = presentationMode ? demoActiveUserId : currentStaff?.user_id
  const activeUnitId = activeUser?.unit_id ?? activeUser?.unitId

  useEffect(() => {
    if (presentationMode || !canManageAccounts || activePage !== 'users') return undefined
    let active = true
    api.getStaffUsers()
      .then((users) => {
        if (active) setStaffUsers(users)
      })
      .catch((usersError) => {
        if (active) setError(usersError.message || 'Could not load staff accounts.')
      })
    return () => {
      active = false
    }
  }, [activePage, activeRole, canManageAccounts])
  const activeAssignedDispatches = dispatches.flatMap((dispatch) => (dispatch.assignments || []).map((assignment) => {
    const incident = incidents.find((item) => item.id === assignment.incidentId)
    const unit = units.find((item) => item.id === assignment.unitId)
    return { dispatch, assignment, incident, unit }
  })).filter(({ dispatch, assignment, incident }) => (
    String(dispatch.status).toLowerCase() !== 'completed'
    && ['assigned', 'in progress'].includes(String(incident?.status).toLowerCase())
    && (activeRole !== fieldResponderRole || String(activeUnitId) === String(assignment.unitId))
  ))
  const presentationRoute = isDemoMode
    ? activeAssignedDispatches.find(({ assignment }) => assignment.incidentId === '2')
    : null
  const activeRouteMapTargets = activeAssignedDispatches.map((target) => ({
    ...target,
    key: `dispatch:${target.dispatch.id}`,
    pending: false,
  }))
  const pendingIncidentMapTargets = canCoordinate
    ? incidents.filter((incident) => incident.status.toLowerCase() === 'pending').map((incident) => ({
        key: `incident:${incident.id}`,
        incident,
        unit: null,
        dispatch: null,
        pending: true,
        assignment: {
          incidentId: incident.id,
          incidentLabel: incident.barangay,
          unitId: '',
          unitName: 'No unit assigned',
        },
      }))
    : []
  const routeMapTargets = [...activeRouteMapTargets, ...pendingIncidentMapTargets]
  const presentationRouteTarget = activeRouteMapTargets.find((target) => (
    target.dispatch.id === presentationRoute?.dispatch.id
  ))
  const getSelectedMapTarget = (selectedKey) => routeMapTargets.find((target) => target.key === selectedKey)
    || presentationRouteTarget
    || activeRouteMapTargets[0]
    || pendingIncidentMapTargets[0]
  const overviewRoute = getSelectedMapTarget(selectedOverviewDispatchId)
  const selectedDispatchMapRoute = getSelectedMapTarget(selectedDispatchMapId)
>>>>>>> 2d0d079ecee48ae203fcbfaaf0a5b4f3b74ca029
  const allNavItems = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'incidents', label: 'Incidents', icon: ShieldAlert },
    { id: 'barangays', label: 'Barangay', icon: MapPin },
    { id: 'roads', label: 'Road network', icon: Route },
    { id: 'units', label: 'Rescue units', icon: Truck },
    { id: 'dispatches', label: 'Dispatches', icon: ClipboardList },
    { id: 'logs', label: 'System activity', icon: Activity },
    { id: 'users', label: 'User roles', icon: Users },
  ]
  const navItems = allNavItems.filter((item) => rolePages[activeRole]?.includes(item.id))
  const pageTitle = navItems.find((item) => item.id === activePage)?.label || 'Overview'
  const visibleBarangays = demoBarangays.filter((barangay) => barangay.toLowerCase().includes(barangaySearch.toLowerCase()))
  const getNodeName = (nodeId) => {
    const node = nodes.find((item) => String(item.node_id ?? item.nodeId ?? item.id) === String(nodeId))
    return node?.name ?? node?.road_name ?? node?.roadName ?? node?.street_name ?? node?.streetName ?? (nodeId ? `Node ${nodeId}` : '—')
  }

  const addIncident = async (event) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setIncidentSubmitting(true)
    try {
      if (activeRole === 'Barangay personnel' && !incidentPhoto) {
        throw new Error('Take a photo with the camera before submitting this report.')
      }
      const barangay = form.get('barangay')
<<<<<<< HEAD
      console.log('[Incident Debug] nodes:', nodes)
      console.log('[Incident Debug] nodes is array:', Array.isArray(nodes))
      console.log('Nodes passed to incident:', nodes)
      console.log('Number of nodes:', nodes?.length)
      const locationNodeId = await api.resolveBarangayNodeId(barangay, nodes)
=======
      const { locationNodeId, location } = await api.resolveBarangayLocation(barangay, nodes)
>>>>>>> 2d0d079ecee48ae203fcbfaaf0a5b4f3b74ca029
      await api.createIncident({
        location_node_id: locationNodeId,
        location_latitude: location[0],
        location_longitude: location[1],
        people_affected: form.get('people_affected'),
        barangay,
        urgency_level: form.get('urgency_level'),
        source: canCoordinate ? form.get('source') : 'Barangay personnel',
        photo_data_url: incidentPhoto || undefined,
      })
      setModal(false)
      setIncidentPhoto('')
      await refresh()
      setNotice(`Incident submitted in ${barangay}; it is pending coordinator review.`)
    } catch (requestError) {
      setNotice(requestError.message || 'Could not create incident')
    } finally {
      setIncidentSubmitting(false)
    }
  }

  const changeUnitStatus = async (unitId, status) => {
    const unit = units.find((item) => item.id === String(unitId))
    let reason
    let confirmReturn = false
    if (status === 'Unavailable') {
      reason = window.prompt('Why is this unit unavailable?')
      if (!reason?.trim()) {
        setNotice('Enter a reason before making the unit unavailable.')
        return
      }
    }
    if (status === 'Available' && unit?.status === 'Unavailable') {
      confirmReturn = window.confirm('Confirm returning this unavailable unit to Available?')
      if (!confirmReturn) return
    }
    try {
      await api.updateUnit(unitId, status, { reason, confirmReturn })
      await refresh()
      setNotice('Unit status updated')
    } catch (requestError) {
      setNotice(requestError.message || 'Could not update unit')
    }
  }

  const submitRoadReport = async (event) => {
    event.preventDefault()
    if (!roadReportPhoto) {
      setNotice('Take a photo with the camera before submitting this road report.')
      return
    }
    const form = new FormData(event.currentTarget)
    setRoadReportSubmitting(true)
    try {
      await api.submitRoadReport({
        edge_id: form.get('edge_id'),
        is_passable: form.get('is_passable') === 'true',
        photo_data_url: roadReportPhoto,
      })
      setRoadReportModal(false)
      setRoadReportPhoto('')
      await refresh()
      setNotice('Road report submitted for coordinator verification.')
    } catch (requestError) {
      setNotice(requestError.message || 'Could not submit road report.')
    } finally {
      setRoadReportSubmitting(false)
    }
  }

  const reviewRoadReport = async (reportId, action, options = {}) => {
    if (action === 'Reject') {
      const reason = window.prompt('Enter the reason for rejecting this road report:')
      if (!reason?.trim()) {
        setNotice('A rejection reason is required.')
        return
      }
      options = { reason }
    }
    if (action === 'Update') {
      const passability = window.prompt('Enter Passable or Impassable to update this verified report:')
      if (!['Passable', 'Impassable'].includes(passability)) {
        setNotice('Enter exactly Passable or Impassable.')
        return
      }
      options = { is_passable: passability === 'Passable' }
    }
    try {
      await api.reviewRoadReport(reportId, action, options)
      await refresh()
      setNotice(action === 'Reject' ? 'Road report rejected.' : 'Road report verified; the status expires in 6 hours.')
    } catch (requestError) {
      setNotice(requestError.message || 'Could not update road report.')
    }
  }

  const decideRouteProposal = async (proposalId, decision) => {
    try {
      await api.decideRouteProposal(proposalId, decision)
      await refresh()
      setNotice(decision === 'Confirm'
        ? 'Proposed route confirmed; the dispatcher was notified.'
        : 'Route proposal cancelled; the active route was left unchanged.')
    } catch (requestError) {
      setNotice(requestError.message || 'Could not update the route proposal.')
    }
  }

  const reviewIncident = async (incidentId, action) => {
    const reason = action === 'Reject' ? window.prompt('Enter the reason for rejecting this report:') : ''
    if (action === 'Reject' && (!reason?.trim() || reason.trim().length < 5 || reason.trim().length > 500)) {
      setNotice('Enter a rejection reason between 5 and 500 characters.')
      return
    }
    try {
      await api.verifyIncident(incidentId, action, reason || '')
      await refresh()
      setNotice(action === 'Verify' ? 'Report verified.' : 'Report rejected; the reason is visible to the reporter.')
    } catch (requestError) {
      setNotice(requestError.message || `Could not ${action.toLowerCase()} the report`)
    }
  }

  const recommendDispatches = async (navigateToDispatches = true) => {
    try {
      const result = await api.getDispatchRecommendations()
<<<<<<< HEAD


      const assignments = (result.assignments || []).map((assignment) => {
        const incidentId = String(assignment.incident_id)
        const unitId = String(assignment.unit_id)

        const incident = incidents.find(
          (item) => String(item.id) === incidentId
        )
        const unit = units.find(
          (item) => String(item.id) === unitId
        )

        return {
          ...assignment,
          incidentId,
          incidentLabel:
            incident?.barangay || `Incident ${incidentId}`,
          unitId,
          unitName:
            unit?.name || `Rescue Unit ${unitId}`,
          priority:
            incident?.priority || 'Medium',
          distanceKm: Number(assignment.distance_km),
          nodeIds: assignment.path || [],
          estimatedTimeMinutes:
            Number(assignment.estimated_time_minutes),
        }
      })



      if (!assignments.length) {
=======
      if (!Array.isArray(result.assignments)) {
        throw new Error('The recommendation service returned an invalid assignment list')
      }
      const assignments = result.assignments.map((assignment) => {
        const incidentId = String(assignment.incidentId ?? assignment.incident_id ?? '')
        const unitId = String(assignment.unitId ?? assignment.unit_id ?? '')
        const incident = incidents.find((item) => item.id === incidentId)
        const unit = units.find((item) => item.id === unitId)
        const nodeIds = assignment.nodeIds ?? assignment.node_ids ?? assignment.path ?? []
        const edgeIds = assignment.edgeIds ?? assignment.edge_ids ?? nodeIds.slice(1).map((nodeId, index) => (
          roads.find((road) => String(road.from_node_id ?? road.fromNodeId) === String(nodeIds[index])
            && String(road.to_node_id ?? road.toNodeId) === String(nodeId)
            && road.condition === 'Passable')?.id
        )).filter((edgeId) => edgeId != null)
        const routeStatus = assignment.routeStatus ?? assignment.route_status ?? (nodeIds.length ? 'Active' : 'Unreachable')
        const priority = assignment.priority || incident?.priority || 'Medium'
        return {
          ...assignment,
          incidentId,
          incidentLabel: assignment.incidentLabel || incident?.barangay || `Incident ${incidentId}`,
          unitId,
          unitName: assignment.unitName || unit?.name || `Rescue Unit ${unitId}`,
          distanceKm: assignment.distanceKm ?? assignment.distance_km ?? null,
          nodeIds,
          edgeIds,
          routeStatus,
          geometryPositions: assignment.geometryPositions ?? assignment.geometry_positions,
          alternativeGeometryPositions: assignment.alternativeGeometryPositions ?? assignment.alternative_geometry_positions,
          alternativeDistanceKm: assignment.alternativeDistanceKm ?? assignment.alternative_distance_km,
          priority,
        }
      })

      const unassignedIncidentIds = result.unassignedIncidentIds ?? result.unassigned_incident_ids ?? []
      const unassignedReasons = result.unassignedReasons ?? result.unassigned_reasons ?? {}
      const verifiedPendingIncidents = incidents.filter((incident) => (
        incident.status.toLowerCase() === 'pending' && incident.verificationStatus === 'Verified'
      ))
      const pendingVerificationIncidents = incidents.filter((incident) => (
        incident.status.toLowerCase() === 'pending' && incident.verificationStatus === 'Pending verification'
      ))

      if (!assignments.length && !unassignedIncidentIds.length) {
>>>>>>> 2d0d079ecee48ae203fcbfaaf0a5b4f3b74ca029
        setRecommendations([])
        if (pendingVerificationIncidents.length && !verifiedPendingIncidents.length) {
          setNotice('No verified pending incidents are eligible yet. Verify reports before generating recommendations.')
        } else if (navigateToDispatches) {
          setNotice('No verified pending incidents are eligible for recommendations.')
        }
        return
      }

      setRecommendations([{
        id: 'draft-plan',
        assignments,
        unassignedIncidentIds,
        unassignedReasons,
      }])
      if (navigateToDispatches) {
        setActivePage('dispatches')
      } else if (!assignments.length) {
        const warnings = unassignedIncidentIds.map((incidentId) => (
          `Incident ${incidentId}: ${unassignedReasons[incidentId] || 'No feasible unit or passable route'}`
        ))
        setNotice(`No feasible dispatch recommendation. ${warnings.join('; ')}`)
      }
    } catch (requestError) {
      setNotice(requestError.message || 'Could not compute dispatch recommendations')
    }
  }

  const createDispatches = async (recommendation) => {
    if (dispatchSubmitting) return
    setDispatchSubmitting(true)
    try {
      const created = await Promise.all(recommendation.assignments.map((assignment) => api.createDispatch({
        unit_id: assignment.unitId,
        incident_id: assignment.incidentId,
        assigned_by: activeUserId,
        distanceKm: assignment.distanceKm,
        nodeIds: assignment.nodeIds,
        edgeIds: assignment.edgeIds,
        routeStatus: assignment.routeStatus,
        geometryPositions: assignment.geometryPositions,
      })))
      setRecommendations((current) => current.filter((item) => item.id !== recommendation.id))
      setNotice(`${created.length} dispatch record(s) created`)
      await refresh()
    } catch (requestError) {
      setNotice(requestError.message || 'Could not create dispatch')
    } finally {
      setDispatchSubmitting(false)
    }
  }

  const resetSampleData = async () => {
    api.resetDemoData()
    setRecommendations([])
    await refresh()
    setNotice('Sample data reset')
  }

  const changeActiveUser = (userId) => {
    const nextUser = demoUsers.find((user) => user.id === userId)
    if (!nextUser || nextUser.active === false) return
    setDemoActiveUserId(userId)
    if (!rolePages[nextUser?.role]?.includes(activePage)) setActivePage('overview')
  }

  const changeDemoUserRole = (userId, role) => {
    setDemoUsers((current) => current.map((user) => user.id === userId ? { ...user, role } : user))
  }

  const addDemoUser = (event) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const name = String(form.get('name') || '').trim()
    const email = String(form.get('email') || '').trim().toLowerCase()
    if (demoUsers.some((user) => user.email.toLowerCase() === email)) {
      setNotice('An account with that email already exists')
      return
    }
    const id = String(Math.max(0, ...demoUsers.map((user) => Number(user.id) || 0)) + 1)
    setDemoUsers((current) => [...current, { id, name, email, role: form.get('role'), active: true }])
    event.currentTarget.reset()
    setNotice('Demo account added')
  }

  const toggleDemoUser = (userId) => {
    const user = demoUsers.find((item) => item.id === userId)
    if (!user || user.id === activeUser?.id) return
    const isActive = user.active !== false
    if (isActive && activeDemoUsers.length <= 1) {
      setNotice('At least one demo account must remain active')
      return
    }
    setDemoUsers((current) => current.map((item) => item.id === userId ? { ...item, active: !isActive } : item))
    setNotice(isActive ? 'Demo account disabled' : 'Demo account enabled')
  }

  const addStaffUser = async (event) => {
    event.preventDefault()
    const formElement = event.currentTarget
    const form = new FormData(formElement)
    try {
      const user = await api.createStaffUser({
        full_name: String(form.get('full_name') || '').trim(),
        username: String(form.get('username') || '').trim(),
        password: String(form.get('password') || ''),
        role: String(form.get('role') || ''),
        unit_id: String(form.get('unit_id') || '') || null,
      })
      setStaffUsers((current) => [...current, user].sort((first, second) => first.full_name.localeCompare(second.full_name)))
      formElement.reset()
      setNewStaffRole('Barangay personnel')
      setNotice(`Staff account created for ${user.full_name}`)
    } catch (requestError) {
      setNotice(requestError.message || 'Could not create staff account')
    }
  }

  const saveStaffProfile = async (event) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setStaffProfileSaving(true)
    try {
      const updated = await api.updateStaffUserProfile(editingStaffUser.user_id, {
        full_name: String(form.get('full_name') || '').trim(),
        username: String(form.get('username') || '').trim(),
        password: String(form.get('password') || ''),
      })
      setStaffUsers((current) => current.map((user) => user.user_id === updated.user_id ? { ...user, ...updated } : user))
      if (updated.user_id === currentStaff?.user_id) setCurrentStaff((current) => ({ ...current, ...updated }))
      setEditingStaffUser(null)
      setNotice(`Staff account updated for ${updated.full_name}`)
    } catch (requestError) {
      setNotice(requestError.message || 'Could not update staff account')
    } finally {
      setStaffProfileSaving(false)
    }
  }

  const toggleStaffUser = async (user) => {
    try {
      const updated = await api.setStaffUserActive(user.user_id, !user.is_active)
      setStaffUsers((current) => current.map((item) => item.user_id === updated.user_id ? { ...item, ...updated } : item))
      setNotice(`${updated.full_name}'s account ${updated.is_active ? 'enabled' : 'disabled'}`)
    } catch (requestError) {
      setNotice(requestError.message || 'Could not update staff account')
    }
  }

  const changeStaffUserRole = async (user, role) => {
    const unitId = role === 'Dispatcher' ? user.unit_id || units[0]?.id : null
    if (role === 'Dispatcher' && !unitId) {
      setNotice('Add a rescue unit before assigning a Dispatcher role.')
      return
    }
    try {
      const updated = await api.setStaffUserRole(user.user_id, role, unitId)
      setStaffUsers((current) => current.map((item) => item.user_id === updated.user_id ? { ...item, ...updated } : item))
      setNotice(`${updated.full_name}'s role changed to ${role}`)
    } catch (requestError) {
      setNotice(requestError.message || 'Could not change staff role')
    }
  }

  const logActorLabel = (log) => {
    if (!presentationMode) {
      if (log.user_name) return `${log.user_name}${log.role ? ` · ${log.role}` : ''}`
      return 'System'
    }
    const userId = String(log.userId ?? log.user_id ?? '')
    const user = demoUsers.find((item) => item.id === userId)
    if (user) return `${user.name} · ${user.role}`
    if (log.actor && log.actor !== `User ${userId}`) return log.actor
    return userId ? `User ${userId} · Role unavailable` : 'System'
  }

  const toggleNotifications = async () => {
    const opening = !notificationsOpen
    setNotificationsOpen(opening)
    if (!opening) return
    try {
      const result = await api.markDemoNotificationsRead()
      if (presentationMode) setNotifications(result)
      else setNotifications((current) => current.map((item) => ({ ...item, read: true })))
    } catch (requestError) {
      setNotice(requestError.message || 'Could not mark notifications as read')
    }
  }

  const updateDispatch = async (dispatchId, status) => {
    try {
      await api.updateDispatchStatus(dispatchId, status)
      await refresh()
      setNotice(`Dispatch ${dispatchId} marked ${status.toLowerCase()}`)
    } catch (requestError) {
      setNotice(requestError.message || 'Could not update route status')
    }
  }

  const signIn = async (event) => {
    event.preventDefault()
    if (presentationMode) {
      const user = demoUsers.find((item) => item.id === String(demoActiveUserId))
      if (!user || user.active === false || loginPassword !== 'demo123') {
        setLoginError('Choose an active demo account and enter the demo password shown below.')
        return
      }
      window.localStorage.setItem('flood-dispatch-demo-session', JSON.stringify(user.id))
      setActivePage('overview')
      setLoginError('')
      setIsAuthenticated(true)
      return
    }

    try {
      const user = await api.loginStaff(loginUsername, loginPassword)
      setCurrentStaff(user)
      setActivePage('overview')
      setLoginError('')
      setIsAuthenticated(true)
    } catch (requestError) {
      setLoginError(requestError.message || 'Sign-in failed. Check your username and password.')
    }
  }

  const signOut = async () => {
    if (presentationMode) {
      window.localStorage.removeItem('flood-dispatch-demo-session')
      setLoginPassword('')
      setIsAuthenticated(false)
      return
    }
    try {
      await api.logoutStaff()
      setCurrentStaff(null)
      setLoginPassword('')
      setIsAuthenticated(false)
      setActivePage('overview')
    } catch (requestError) {
      setNotice(requestError.message || 'Could not sign out. Retry before leaving this device.')
    }
  }

  const incidentsTable = (items) => (
    <div className="table-scroll">
      <table className="data-table">
        <thead><tr><th>Report</th><th>Photo</th><th>Location</th><th>Affected</th><th>Source / received</th><th>Verification</th><th>Assigned unit</th>{canCoordinate && <th>Review</th>}</tr></thead>
        <tbody>{items.map((incident) => {
          const assignment = dispatches.flatMap((dispatch) => dispatch.assignments || [])
            .find((item) => item.incidentId === incident.id)
          const unit = units.find((item) => item.id === String(assignment?.unitId))
          const dispatcher = demoUsers.find((user) => (
            user.role === fieldResponderRole && String(user.unitId) === String(assignment?.unitId)
          ))
          return <tr key={incident.id}>
            <td><strong>Incident {incident.id}</strong><small>{incident.need_type || incident.type}</small></td>
            <td>{incident.hasPhoto ? <a href={`${api.API_URL}/incidents/${incident.id}/photo`} target="_blank" rel="noreferrer"><img className="incident-photo-thumb" crossOrigin="use-credentials" src={`${api.API_URL}/incidents/${incident.id}/photo`} alt={`Photo for incident ${incident.id}`} /></a> : '—'}</td>
            <td>{incident.landmark || incident.locationNodeName || getNodeName(incident.locationNodeId)}<small>{incident.barangay}</small></td>
            <td>{incident.people}</td>
            <td>{incident.source}<small>{incident.reported}</small></td>
            <td><StatusPill tone={incident.verificationStatus.toLowerCase().replaceAll(' ', '-')}>{incident.verificationStatus}</StatusPill></td>
            <td>{assignment ? unit?.name || dispatcher?.name || `Rescue Unit ${assignment.unitId}` : '—'}</td>
            {canCoordinate && <td>{incident.verificationStatus === 'Pending verification'
              ? <div className="table-actions"><button className="button-secondary" type="button" onClick={() => reviewIncident(incident.id, 'Verify')}>Verify</button><button className="button-secondary reject-button" type="button" onClick={() => reviewIncident(incident.id, 'Reject')}>Reject</button></div>
              : incident.rejection_reason || incident.verifier_name || '—'}</td>}
          </tr>
        })}</tbody>
      </table>
      {!items.length && <p className="empty-state">No incidents to display.</p>}
    </div>
  )

  const unitsTable = () => (
    <div className="table-scroll">
      <table className="data-table">
        <thead><tr><th>Unit ID</th><th>Unit type</th><th>Station</th><th>Capacity</th><th>Status</th>{canCoordinate && <th>Update status</th>}</tr></thead>
        <tbody>{units.map((unit) => (
          <tr key={unit.id}>
            <td><strong>{unit.name}</strong><small>{unit.id}</small></td>
            <td>{unit.type}</td>
            <td>{unit.currentNodeName || getNodeName(unit.current_node_id ?? unit.currentNodeId)}</td>
            <td>{unit.capacity ?? '—'}</td>
            <td><StatusPill tone={unit.status.toLowerCase().replace(' ', '-')}>{unit.status}</StatusPill></td>
            {canCoordinate && <td><select className="inline-select" aria-label={`Update ${unit.name} status`} value={unit.status} onChange={(event) => changeUnitStatus(unit.id, event.target.value)}>
              {!['Available', 'Unavailable'].includes(unit.status) && <option>{unit.status}</option>}
              <option>Available</option><option>Unavailable</option>
            </select></td>}
          </tr>
        ))}</tbody>
      </table>
    </div>
  )

  const roadsTable = () => (
    <div className="table-scroll">
      <table className="data-table">
        <thead><tr><th>Road segment</th><th>Map category</th><th>Distance</th><th>Road status</th><th>Last verified</th><th>Expires</th></tr></thead>
        <tbody>{roads.map((road) => (
          <tr key={road.id}>
            <td><strong>{road.name || `${getNodeName(road.from_node_id ?? road.fromNodeId)} → ${getNodeName(road.to_node_id ?? road.toNodeId)}`}</strong><small>Edge {road.id}</small></td>
            <td>{road.road_category || 'Not recorded'}{road.is_simulated && <small>Approximate demo</small>}</td>
            <td>{road.distanceKm != null ? <>{road.distanceEstimated ? '~' : ''}{Number(road.distanceKm).toFixed(2)} km{road.distanceEstimated && <small>Approximate</small>}</> : 'Unavailable'}</td>
            <td><StatusPill tone={road.condition === 'Passable' ? 'open' : road.condition === 'Impassable' ? 'blocked' : 'unknown'}>{road.hasConflict ? 'Unknown · conflicting reports' : road.condition}</StatusPill></td>
            <td>{road.lastVerifiedAt ? new Date(road.lastVerifiedAt).toLocaleString() : 'Never'}</td>
            <td>{road.expiresAt ? new Date(road.expiresAt).toLocaleString() : '—'}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  )

  const dispatchTable = (items) => (
    <div className="table-scroll">
      <table className="data-table">
        <thead><tr><th>Dispatch</th><th>Incident</th><th>Unit</th><th>Route distance</th><th>Status</th></tr></thead>
        <tbody>{items.map((dispatch) => (
          <tr key={dispatch.id}>
            <td><strong>{dispatch.id}</strong><small>{dispatch.createdAt}</small></td>
            <td>{dispatch.assignments?.map((assignment) => assignment.incidentLabel || assignment.barangay).join(', ') || '—'}</td>
            <td>{dispatch.assignments?.map((assignment) => assignment.unitName).join(', ') || '—'}</td>
            <td>{dispatch.assignments?.map((assignment) => assignment.eta).join(', ') || '—'}</td>
            <td><StatusPill tone={dispatch.routeStatus === 'Unreachable' ? 'blocked' : dispatch.status.toLowerCase()}>{dispatch.routeStatus === 'Unreachable' ? 'Route blocked' : dispatch.status}</StatusPill></td>
          </tr>
        ))}</tbody>
      </table>
      {!items.length && <p className="empty-state">No dispatches recorded.</p>}
    </div>
  )

  const pageContent = () => {
    if (activePage === 'users') {
      if (presentationMode) return <>
        <PageHeading title="User accounts" subtitle="Manage simulated presentation accounts. These do not control API permissions." />
        <form className="panel account-form" onSubmit={addDemoUser}>
          <label>Full name<input name="name" autoComplete="off" required /></label>
          <label>Email<input name="email" type="email" autoComplete="off" required /></label>
          <label>Role<select name="role" defaultValue="Coordinator">{managedStaffRoles.map((role) => <option key={role}>{role}</option>)}</select></label>
          <button className="button-primary" type="submit"><Plus size={15} /> Add demo account</button>
        </form>
        <section className="panel"><div className="table-scroll"><table className="data-table"><thead><tr><th>Demo user</th><th>Prototype role</th><th>Assigned rescue unit</th><th>Role permissions</th><th>Account</th><th>Action</th></tr></thead><tbody>{demoUsers.map((user) => <tr key={user.id}>
          <td><strong>{user.name}</strong><small>{user.email}</small></td>
          <td>{user.role === fieldResponderRole ? fieldResponderRole : <select className="inline-select" aria-label={`Change role for ${user.name}`} value={user.role} onChange={(event) => changeDemoUserRole(user.id, event.target.value)}><option>Coordinator</option><option>Barangay personnel</option><option>Dispatcher</option><option>Administrator</option></select>}</td>
          <td>{user.unitId ? units.find((unit) => unit.id === String(user.unitId))?.name || `Rescue Unit ${user.unitId}` : '—'}</td>
          <td>{user.role === 'Super Administrator' ? 'All system and operational permissions' : user.role === 'Coordinator' ? 'Incidents, roads, units, dispatch recommendations' : user.role === 'Barangay personnel' ? 'Own incident and road reports' : user.role === fieldResponderRole ? 'Assigned routes and status updates' : 'Accounts and system logs'}</td>
          <td><StatusPill tone={user.active === false ? 'blocked' : 'available'}>{user.active === false ? 'Disabled' : 'Active'}</StatusPill></td>
          <td><button className="button-secondary account-toggle" type="button" disabled={user.id === activeUser?.id || (user.active !== false && activeDemoUsers.length <= 1)} onClick={() => toggleDemoUser(user.id)}>{user.active === false ? 'Enable' : 'Disable'}</button></td>
        </tr>)}</tbody></table></div></section>
      </>

      return <>
        <PageHeading title="Staff accounts" subtitle="Manage staff access for the Bulihan response workspace. Residents can submit reports without an account." />
        <div className="account-summary" aria-label="Staff account summary">
          <article className="account-summary-card">
            <span className="account-summary-icon"><Users size={18} /></span>
            <div><span>Total accounts</span><strong>{staffUsers.length}</strong></div>
          </article>
          <article className="account-summary-card">
            <span className="account-summary-icon account-summary-icon-active"><Check size={18} /></span>
            <div><span>Active</span><strong>{staffUsers.filter((user) => user.is_active).length}</strong></div>
          </article>
          <article className="account-summary-card">
            <span className="account-summary-icon account-summary-icon-disabled"><ShieldAlert size={18} /></span>
            <div><span>Disabled</span><strong>{staffUsers.filter((user) => !user.is_active).length}</strong></div>
          </article>
        </div>
        <section className="panel account-create-panel">
          <div className="account-section-heading">
            <div className="account-section-icon"><Plus size={19} /></div>
            <div><h3>Create staff account</h3><p>Set a sign-in name, temporary password, and role permissions.</p></div>
          </div>
          <form className="account-form" onSubmit={addStaffUser}>
            <label>Full name<input name="full_name" autoComplete="name" maxLength="120" placeholder="e.g. Alex Reyes" required /></label>
            <label>Username<input name="username" autoComplete="off" pattern="[A-Za-z0-9._-]{3,64}" placeholder="3–64 letters, numbers, . _ -" required /></label>
            <label>Temporary password<input name="password" type="password" autoComplete="new-password" minLength="12" placeholder="At least 12 characters" required /></label>
            <label>Staff role<select name="role" value={newStaffRole} onChange={(event) => setNewStaffRole(event.target.value)}>{managedStaffRoles.map((role) => <option key={role}>{role}</option>)}</select></label>
            {newStaffRole === 'Dispatcher' && <label>Assigned rescue unit<select name="unit_id" required defaultValue=""><option value="" disabled>Select a unit</option>{units.map((unit) => <option key={unit.id} value={unit.id}>{unit.name}</option>)}</select></label>}
            <div className="account-form-submit"><button className="button-primary" type="submit"><Plus size={16} /> Create account</button></div>
          </form>
          <p className="account-security-note"><ShieldAlert size={15} /><span>Passwords are stored as salted hashes. Share temporary passwords securely and require staff to change them before operational use.</span></p>
        </section>
        <section className="panel account-list-panel">
          <div className="account-list-heading">
            <div><h3>Staff directory</h3><p>{staffUsers.length} {staffUsers.length === 1 ? 'account' : 'accounts'} · Update roles, profile details, and access status.</p></div>
            <span className="account-list-count">{visibleStaffUsers.length} shown</span>
          </div>
          <div className="account-toolbar">
            <label className="search-field account-search"><Search size={16} /><input value={staffSearch} onChange={(event) => setStaffSearch(event.target.value)} placeholder="Search name, username, or role" aria-label="Search staff accounts" /></label>
            <label className="account-status-filter"><span>Status</span><select value={staffStatusFilter} onChange={(event) => setStaffStatusFilter(event.target.value)} aria-label="Filter staff accounts by status"><option>All accounts</option><option>Active</option><option>Disabled</option></select></label>
          </div>
          <div className="table-scroll"><table className="data-table account-table"><thead><tr><th>Staff member</th><th>Role</th><th>Assigned unit</th><th>Account status</th><th>Actions</th></tr></thead><tbody>{visibleStaffUsers.map((user) => <tr key={user.user_id}>
            <td><div className="account-person"><span className="account-person-avatar">{user.full_name.split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase()}</span><div><strong>{user.full_name}</strong><small>@{user.username}{user.user_id === activeUser?.user_id ? ' · You' : ''}</small></div></div></td>
            <td>{user.role === 'Super Administrator'
              ? <StatusPill tone="critical">Super Administrator</StatusPill>
              : <select className="inline-select" aria-label={`Change role for ${user.full_name}`} value={user.role} onChange={(event) => changeStaffUserRole(user, event.target.value)}>{managedStaffRoles.map((role) => <option key={role}>{role}</option>)}</select>}</td>
            <td>{user.role === 'Dispatcher' ? units.find((unit) => String(unit.id) === String(user.unit_id))?.name || `Unit ${user.unit_id}` : <span className="muted">Not applicable</span>}</td>
            <td><StatusPill tone={user.is_active ? 'available' : 'blocked'}>{user.is_active ? 'Active' : 'Disabled'}</StatusPill></td>
            <td><div className="account-actions">
              {(user.role !== 'Super Administrator' || currentStaff?.role === 'Super Administrator') && <button className="button-secondary account-toggle" type="button" onClick={() => setEditingStaffUser(user)}>Edit</button>}
              {user.role === 'Super Administrator' && currentStaff?.role !== 'Super Administrator'
                ? <span className="muted" title="Only a Super Administrator can manage this account">Protected</span>
                : <button className={`button-secondary account-toggle ${user.is_active ? 'account-disable-button' : 'account-enable-button'}`} type="button" disabled={user.user_id === currentStaff?.user_id} onClick={() => toggleStaffUser(user)}>{user.is_active ? 'Disable' : 'Enable'}</button>}
            </div></td>
          </tr>)}</tbody></table></div>
          {!staffUsers.length && <div className="account-empty-state"><span className="account-empty-icon"><Users size={20} /></span><strong>No staff accounts yet</strong><p>Create an account above to give authorized staff access.</p></div>}
          {!!staffUsers.length && !visibleStaffUsers.length && <p className="account-filter-empty">No staff accounts match these filters. Try a different search or status.</p>}
        </section>
      </>
    }

    if (activePage === 'barangays') return <>
      <PageHeading title="Barangay" subtitle="Current prototype coverage: Bulihan, Malolos, Bulacan." action={<button className="button-primary" onClick={() => setModal(true)}><Plus size={16} /> New incident</button>} />
      <div className="toolbar">
        <label className="search-field"><Search size={16} /><input value={barangaySearch} onChange={(event) => setBarangaySearch(event.target.value)} placeholder="Search barangay" /></label>
        <span className="muted">1 active barangay</span>
      </div>
      <section className="panel"><div className="table-scroll"><table className="data-table"><thead><tr><th>Barangay</th><th>Total incidents</th><th>Open incidents</th></tr></thead><tbody>{visibleBarangays.map((barangay) => {
        const records = incidents.filter((incident) => incident.barangay === barangay)
        const openRecords = records.filter((incident) => !['Resolved', 'Completed'].includes(incident.status))
        return <tr key={barangay}><td><strong>{barangay}</strong></td><td>{records.length}</td><td>{openRecords.length}</td></tr>
      })}</tbody></table>{!visibleBarangays.length && <p className="empty-state">No barangays match that search.</p>}</div></section>
    </>

    if (activePage === 'incidents') return <>
      <PageHeading title="Incidents" subtitle="Incident urgency, status, and linked road location in Bulihan." action={<button className="button-primary" onClick={() => setModal(true)}><Plus size={16} /> New incident</button>} />
      <div className="toolbar">
        <label className="search-field"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search incident or road name" /></label>
        <label className="select-field"><Filter size={15} /><select value={priorityFilter} onChange={(event) => setPriorityFilter(event.target.value)}><option>All priorities</option>{priorities.map((priority) => <option key={priority}>{priority}</option>)}</select></label>
      </div>
      <section className="panel">{incidentsTable(visibleIncidents)}</section>
    </>

    if (activePage === 'units') return <>
      <PageHeading title="Rescue units" subtitle="Unit capacity, current road location, and deployment status." />
      <section className="panel">{unitsTable()}</section>
    </>

    if (activePage === 'roads') return <>
      <PageHeading title="Road network" subtitle="Only currently verified reports set a road to Passable or Impassable. Missing, expired, or conflicting reports remain Unknown." action={['Barangay personnel', fieldResponderRole, 'Super Administrator'].includes(activeRole) ? <button className="button-primary" onClick={() => { setRoadReportPhoto(''); setRoadReportModal(true) }}><Plus size={16} /> Submit road report</button> : null} />
      {isDemoMode && <p className="form-note">Approximate demo is scoped to the map's pink Main Road category from Bulihan Standard Map. Node positions and connections are placeholders; distances and passability are simulated. This graph is not for real dispatch. The map marks parts of western Bulihan as unrecorded.</p>}
      {canCoordinate && <section className="panel road-report-queue"><div className="panel-header"><div><h3>Road reports</h3><p className="panel-subtitle">Pending and active records; expired reports return the road to Unknown</p></div><span className="muted">{roadReports.length} reports</span></div>
        <div className="table-scroll"><table className="data-table"><thead><tr><th>Road</th><th>Photo</th><th>Report</th><th>Source / reporter / received</th><th>Verification</th><th>Review</th></tr></thead><tbody>{roadReports.map((report) => {
          const expired = report.verification_status === 'Verified' && report.expires_at && new Date(report.expires_at) <= new Date()
          return <tr key={report.road_report_id}>
            <td><strong>{report.road_name || `Road edge ${report.edge_id}`}</strong><small>{report.from_name} → {report.to_name}</small></td>
            <td>{report.has_photo ? <a href={`${api.API_URL}/road-reports/${report.road_report_id}/photo`} target="_blank" rel="noreferrer"><img className="incident-photo-thumb" crossOrigin="use-credentials" src={`${api.API_URL}/road-reports/${report.road_report_id}/photo`} alt={`Road report ${report.road_report_id}`} /></a> : '—'}</td>
            <td>{report.is_passable ? 'Passable' : 'Impassable'}</td>
            <td>{report.source} · {report.reporter_name || 'Staff'}<small>Received {new Date(report.received_at).toLocaleString()}</small></td>
            <td><StatusPill tone={expired ? 'unavailable' : report.verification_status.toLowerCase().replaceAll(' ', '-')}>{expired ? 'Expired · re-verify' : report.verification_status}</StatusPill><small>Verifier: {report.verifier_name || '—'} · Updated {new Date(report.updated_at).toLocaleString()}</small></td>
            <td><div className="table-actions">{report.verification_status === 'Pending verification' || expired
              ? <><button className="button-secondary" type="button" onClick={() => reviewRoadReport(report.road_report_id, 'Verify')}>Verify</button>{!expired && <button className="button-secondary reject-button" type="button" onClick={() => reviewRoadReport(report.road_report_id, 'Reject')}>Reject</button>}</>
              : <button className="button-secondary" type="button" onClick={() => reviewRoadReport(report.road_report_id, 'Update')}>Update</button>}</div></td>
          </tr>
        })}</tbody></table>{!roadReports.length && <p className="empty-state">No pending or expired road reports. New reports will appear here for verification.</p>}</div>
      </section>}
      <section className="panel">{roadsTable()}</section>
    </>

    if (activePage === 'dispatches' && activeRole === fieldResponderRole) {
      const assignedRoutes = activeAssignedDispatches
        .filter(({ assignment }) => assignment.unitId === String(activeUser.unitId))
        .map(({ dispatch }) => dispatch)
      const selectedDispatch = assignedRoutes.find((dispatch) => dispatch.id === selectedAssignedDispatchId) || assignedRoutes[0]
      const selectedAssignment = selectedDispatch?.assignments.find((assignment) => assignment.unitId === String(activeUser.unitId))
      const selectedIncident = incidents.find((incident) => incident.id === selectedAssignment?.incidentId)
      const selectedRouteUnit = units.find((unit) => unit.id === selectedAssignment?.unitId)
      const assignedUnit = units.find((unit) => unit.id === String(activeUser.unitId))
      return <>
        <PageHeading title="My assigned routes" subtitle={`Dispatcher for ${assignedUnit?.name || `Rescue Unit ${activeUser.unitId}`}. View and update routes assigned to this unit only.`} action={<span className="select-field responder-unit-picker"><Truck size={15} /> {assignedUnit?.name || `Rescue Unit ${activeUser.unitId}`}</span>} />
        {selectedDispatch && selectedAssignment && <section className="panel route-selection-panel">
          <div className="panel-header"><div><p className="eyebrow">Currently viewing</p><h3>Incident {selectedAssignment.incidentId} · {selectedIncident?.barangay || selectedAssignment.incidentLabel}</h3><p className="panel-subtitle">Point A: {selectedAssignment.unitName} · {selectedRouteUnit?.currentNodeName || getNodeName(selectedRouteUnit?.current_node_id ?? selectedRouteUnit?.currentNodeId)} → Point B: Incident {selectedAssignment.incidentId} · {selectedIncident?.locationNodeName || getNodeName(selectedIncident?.locationNodeId)}</p></div><StatusPill tone={selectedDispatch.routeStatus === 'Unreachable' ? 'blocked' : 'available'}>{selectedDispatch.routeStatus === 'Unreachable' ? 'Route blocked' : selectedDispatch.status}</StatusPill></div>
          <div className="map-legend"><i className="legend-recommended" /> Recommended route <i className="legend-passable" /> Passable <i className="legend-impassable" /> Impassable</div>
          <div className="map-frame"><NetworkMap roads={roads} incidents={selectedIncident ? [selectedIncident] : []} originUnit={selectedRouteUnit} demoMode={isDemoMode} /><div className="map-caption">{isDemoMode ? 'Schematic route using the approximate Main Road-only graph (pink in the reference map); positions, weights, and passability are simulated. Not for real dispatch.' : 'Routes connect the assigned unit to the selected incident along connected road edges; red dashed marks an impassable route.'}</div></div>
        </section>}
        <section className="panel"><div className="table-scroll"><table className="data-table"><thead><tr><th>Incident</th><th>Route</th><th>Distance</th><th>Dispatch status</th><th>Update</th></tr></thead><tbody>{assignedRoutes.map((dispatch) => {
          const assignment = dispatch.assignments[0]
          return <tr key={dispatch.id} className={selectedDispatch?.id === dispatch.id ? 'selected-route-row' : ''}>
            <td><button className="route-select-button" type="button" aria-pressed={selectedDispatch?.id === dispatch.id} onClick={() => setSelectedAssignedDispatchId(dispatch.id)}><strong>{assignment.incidentLabel}</strong><small>Incident {assignment.incidentId}</small></button></td>
            <td>{dispatch.routeStatus === 'Unreachable' ? 'No passable route' : assignment.nodeIds?.map(getNodeName).join(' → ') || (assignment.distanceKm != null ? 'Mapped street route' : 'Route details unavailable')}</td><td>{dispatch.routeStatus === 'Unreachable' ? '—' : assignment.distanceKm != null ? `${Number(assignment.distanceKm).toFixed(2)} km` : assignment.eta}</td><td><StatusPill tone={dispatch.routeStatus === 'Unreachable' ? 'blocked' : dispatch.status.toLowerCase().replace(' ', '-')}>{dispatch.routeStatus === 'Unreachable' ? 'Route blocked' : dispatch.status}</StatusPill></td><td><select className="inline-select" aria-label={`Update dispatch ${dispatch.dispatchId} status`} value={dispatch.status} disabled={dispatch.status === 'Completed' || dispatch.routeStatus === 'Unreachable'} onChange={(event) => updateDispatch(dispatch.dispatchId, event.target.value)}>{dispatch.status === 'Assigned' && <><option>Assigned</option><option>En route</option></>}{dispatch.status === 'En route' && <><option>En route</option><option>Completed</option></>}{dispatch.status === 'Completed' && <option>Completed</option>}</select></td></tr>
        })}</tbody></table>{!assignedRoutes.length && <p className="empty-state">{`No active route is currently assigned to ${assignedUnit?.name || `Rescue Unit ${activeUser.unitId}`}.`}</p>}</div></section>
      </>
    }

    if (activePage === 'dispatches') return <>
      <PageHeading title={canCoordinate ? 'Generate plan' : 'Dispatch plan'} subtitle={canCoordinate ? `Re-optimize pending assignments in Bulihan to minimize total route distance using ${assignmentAlgorithmLabel.toLowerCase()}; route lengths use ${routeAlgorithmLabel.toLowerCase()}.` : 'Track route progress and confirmed dispatches for the assigned responder.'} action={canCoordinate ? <button className="button-primary" onClick={recommendDispatches}><RefreshCw size={15} /> Re-optimize plan</button> : null} />
      {canCoordinate && <section className="panel route-proposal-queue"><div className="panel-header"><div><h3>Active dispatch route proposals</h3><p className="panel-subtitle">A confirmed dispatch changes only after coordinator approval.</p></div><span className="muted">{routeProposals.length} pending</span></div>
        {routeProposals.map((proposal) => <article className="route-proposal-card" key={proposal.proposal_id}>
          <div className="route-proposal-copy">
            <strong>Dispatch {proposal.dispatch_id} · Incident {proposal.incident_id} · {proposal.barangay || proposal.landmark || 'Bulihan'}</strong>
            <span>{proposal.reason}</span>
            {proposal.proposal_type === 'Unit replacement' && <span>
              Replacement unit: {proposal.replacement_unit_id
                ? `Rescue Unit ${proposal.replacement_unit_id} · ${proposal.replacement_unit_type || 'unit'}`
                : 'No eligible replacement found'}
            </span>}
            {proposal.route_status === 'Active'
              ? <span>Proposed route: {(proposal.node_ids || []).map(getNodeName).join(' → ')} · {Number(proposal.total_distance).toFixed(2)} km</span>
              : <span className="route-proposal-warning">{proposal.proposal_type === 'Unit replacement'
                ? 'No available unit has both sufficient capacity and a verified passable route. This dispatch remains flagged.'
                : 'No passable route is currently available. Confirming records the blocked route; it does not dispatch the unit.'}</span>}
            <small>{proposal.unit_type || 'Assigned unit'} · Proposed {proposal.created_at ? new Date(proposal.created_at).toLocaleString() : 'just now'}</small>
          </div>
          <div className="table-actions"><button className="button-primary" type="button" disabled={proposal.proposal_type === 'Unit replacement' && (!proposal.replacement_unit_id || proposal.route_status !== 'Active')} onClick={() => decideRouteProposal(proposal.proposal_id, 'Confirm')}>{proposal.proposal_type === 'Unit replacement' ? 'Confirm replacement' : 'Confirm route'}</button><button className="button-secondary" type="button" onClick={() => decideRouteProposal(proposal.proposal_id, 'Cancel')}>Cancel proposal</button></div>
        </article>)}
        {!routeProposals.length && <p className="empty-state">No route changes are awaiting confirmation. Active dispatches remain unchanged.</p>}
      </section>}
      {recommendations.map((recommendation) => <article className="plan-card" key={recommendation.id}>
        <div className="plan-heading"><div><p className="eyebrow">Review before confirming dispatch</p><h3>Distance-minimized assignments</h3></div><span className="muted">{recommendation.unassignedIncidentIds.length} unassigned</span></div>
<<<<<<< HEAD
        <div className="table-scroll"><table className="data-table"><thead><tr><th>Incident</th><th>Unit</th><th>Urgency</th><th>Route distance</th><th>Route path</th></tr></thead><tbody>{recommendation.assignments.map((assignment) => <tr key={assignment.incidentId}><td>{assignment.incidentLabel} · {assignment.incidentId}</td><td>{assignment.unitName} · {assignment.unitId}</td><td>{assignment.priority}</td><td>{assignment.distanceKm == null ? 'Unavailable' : `${assignment.distanceKm.toFixed(2)} km`} km</td><td>{assignment.nodeIds?.join(' → ') || '—'}</td></tr>)}</tbody></table></div>
=======
        {recommendation.assignments.length > 0
          ? <div className="table-scroll"><table className="data-table"><thead><tr><th>Incident</th><th>Unit</th><th>Urgency</th><th>Route distance</th><th>Route path</th></tr></thead><tbody>{recommendation.assignments.map((assignment) => <tr key={assignment.incidentId}><td>{assignment.incidentLabel} · {assignment.incidentId}</td><td>{assignment.unitName} · {assignment.unitId}</td><td>{assignment.priority}</td><td>{assignment.distanceKm != null && Number.isFinite(Number(assignment.distanceKm)) ? `${Number(assignment.distanceKm).toFixed(2)} km` : 'Unavailable'}</td><td>{assignment.nodeIds?.map(getNodeName).join(' → ') || '—'}</td></tr>)}</tbody></table></div>
          : <p className="empty-state">No verified incident has a feasible unit and passable route. Review the warnings below before continuing.</p>}
>>>>>>> 2d0d079ecee48ae203fcbfaaf0a5b4f3b74ca029
        {recommendation.unassignedIncidentIds.length > 0 && <p className="unassigned-notice"><strong>Manual follow-up needed:</strong> {recommendation.unassignedIncidentIds.map((incidentId) => {
          const incident = incidents.find((item) => item.id === String(incidentId))
          const reason = recommendation.unassignedReasons?.[incidentId] || 'No feasible unit or passable route'
          return `${incident?.barangay || 'Incident'} · ${incidentId} — ${reason}`
        }).join(', ')}</p>}
        {canCoordinate && recommendation.assignments.length > 0 && <div className="plan-footer"><small>{assignmentAlgorithmLabel} minimizes total route distance across feasible passable paths. {routeAlgorithmLabel} computes each route.</small><button className="button-primary" disabled={dispatchSubmitting} onClick={() => createDispatches(recommendation)}><Check size={16} /> {dispatchSubmitting ? 'Creating dispatches…' : 'Confirm dispatches'}</button></div>}
      </article>)}
      {canCoordinate && <section className="panel route-preview-panel">
        <div className="panel-header">
          <div><p className="eyebrow">Currently viewing</p><h3>{selectedDispatchMapRoute ? `Incident ${selectedDispatchMapRoute.assignment.incidentId} · ${selectedDispatchMapRoute.incident?.barangay || selectedDispatchMapRoute.assignment.incidentLabel}` : 'No active incidents to view'}</h3><p className="panel-subtitle">Select an assigned route or pending incident to view its location and current route availability.</p></div>
          {routeMapTargets.length > 0 && <label className="select-field map-incident-picker"><MapPin size={15} /><select aria-label="Select incident to show on dispatch map" value={selectedDispatchMapRoute?.key || ''} onChange={(event) => setSelectedDispatchMapId(event.target.value)}>{routeMapTargets.map((target) => <option key={target.key} value={target.key}>Incident {target.assignment.incidentId} · {target.incident?.barangay || target.assignment.incidentLabel}{target.pending ? ' · Pending' : ''}</option>)}</select></label>}
        </div>
        {selectedDispatchMapRoute ? <>
          <p className="assigned-route-context">{selectedDispatchMapRoute.pending
            ? `Pending incident · Incident ${selectedDispatchMapRoute.assignment.incidentId} · ${selectedDispatchMapRoute.incident?.barangay || selectedDispatchMapRoute.assignment.incidentLabel} · no unit assigned yet`
            : `Point A: ${selectedDispatchMapRoute.unit?.name || selectedDispatchMapRoute.assignment.unitName} → Point B: Incident ${selectedDispatchMapRoute.assignment.incidentId} · ${selectedDispatchMapRoute.incident?.barangay || selectedDispatchMapRoute.assignment.incidentLabel} · ${selectedDispatchMapRoute.dispatch.status}`}</p>
          <div className="map-legend"><i className="legend-incident" /> Selected incident {selectedDispatchMapRoute.unit && <><i className="legend-unit" /> Assigned unit <i className="legend-recommended" /> Recommended route <i className="legend-passable" /> Passable <i className="legend-impassable" /> Impassable</>}</div>
          <div className="map-frame"><NetworkMap roads={roads} incidents={selectedDispatchMapRoute.incident ? [selectedDispatchMapRoute.incident] : []} originUnit={selectedDispatchMapRoute.unit} demoMode={isDemoMode} /><div className="map-caption">{selectedDispatchMapRoute.pending
            ? 'Pending incident location is shown without an assigned unit. Re-optimize assignments after unit availability or road conditions change.'
            : isDemoMode ? 'Schematic route using the approximate Main Road-only graph (pink in the reference map); positions, weights, and passability are simulated. Not for real dispatch.' : 'Routes connect the assigned unit to the selected incident along connected road edges; red dashed marks an impassable route.'}</div></div>
        </> : <p className="empty-state">No incidents are currently assigned to a unit.</p>}
      </section>}
      <section className="panel">{dispatchTable(dispatches)}</section>
    </>

    if (activePage === 'logs') return <>
      <PageHeading title="System activity" subtitle="Actions recorded in the system log." action={<button className="button-secondary" onClick={refresh}><RefreshCw size={15} /> Refresh</button>} />
      <section className="panel"><div className="activity-list">{logs.map((log) => <div className="activity-row" key={log.id}><span className="activity-marker" /><div><strong>{log.text}</strong><small>{logActorLabel(log)}</small></div><time>{log.time}</time></div>)}</div></section>
    </>

    return <>
      <PageHeading title="Dispatch overview" subtitle="Network-based flood response coordination · Malolos, Bulacan" action={<><button className="button-secondary" onClick={refresh}><RefreshCw size={15} /> Refresh</button>{canCoordinate && <button className="button-primary" onClick={recommendDispatches}><Route size={16} /> Recommend assignments</button>}</>} />
      {isDemoMode && <div className="sample-banner"><AlertTriangle size={17} /><span><strong>Demo mode</strong> Local sample records are active; changes are saved only in this browser.</span><button onClick={resetSampleData}>Reset sample</button></div>}
      {error && !isDemoMode && <div className="sample-banner"><AlertTriangle size={17} /><span><strong>API notice</strong> {error}</span><button onClick={refresh}>Retry</button></div>}
      <div className="sample-banner"><AlertTriangle size={17} /><span><strong>Decision support only</strong> Coverage is limited to Bulihan. Verify field reports and approve dispatch decisions with an authorized Coordinator or Super Administrator.</span></div>
      <section className="metric-grid">
        <Metric icon={ShieldAlert} label="Open incidents" value={String(openIncidents).padStart(2, '0')} trend="Needs review" tone="red" />
        <Metric icon={Truck} label="Units available" value={String(availableUnits).padStart(2, '0')} trend={`${units.length} registered`} tone="blue" />
        <Metric icon={Route} label="Impassable edges" value={String(blockedRoads).padStart(2, '0')} trend="Road network reports" tone="amber" />
        <Metric icon={Clock3} label="Latest activity" value={formatShortDateTime(logs[0]?.time)} valueTitle={logs[0]?.time || ''} valueClassName="metric-value-time" trend="System log" tone="green" />
      </section>
      <section className="overview-grid">
        <div className="panel map-panel"><div className="panel-header"><div><p className="eyebrow">Currently viewing</p><h3>{overviewRoute ? `Incident ${overviewRoute.assignment.incidentId} · ${overviewRoute.incident?.barangay || overviewRoute.assignment.incidentLabel}` : 'No active incidents to view'}</h3><p className="panel-subtitle">View an assigned route or inspect a pending incident location.</p></div>{routeMapTargets.length > 0 && <label className="select-field map-incident-picker"><MapPin size={15} /><select aria-label="Select overview incident" value={overviewRoute?.key || ''} onChange={(event) => setSelectedOverviewDispatchId(event.target.value)}>{routeMapTargets.map((target) => <option key={target.key} value={target.key}>Incident {target.assignment.incidentId} · {target.incident?.barangay || target.assignment.incidentLabel}{target.pending ? ' · Pending' : ''}</option>)}</select></label>}</div>
          {overviewRoute ? <>
            <p className="assigned-route-context">{overviewRoute.pending
              ? `Pending incident · Incident ${overviewRoute.assignment.incidentId} · ${overviewRoute.incident?.barangay || overviewRoute.assignment.incidentLabel} · no unit assigned yet`
              : `Point A: ${overviewRoute.unit?.name || overviewRoute.assignment.unitName} → Point B: Incident ${overviewRoute.assignment.incidentId} · ${overviewRoute.incident?.barangay || overviewRoute.assignment.incidentLabel} · ${overviewRoute.dispatch.status}`}</p>
            <div className="map-legend"><i className="legend-incident" /> Selected incident {overviewRoute.unit && <><i className="legend-unit" /> Assigned unit <i className="legend-recommended" /> Recommended route <i className="legend-passable" /> Passable <i className="legend-impassable" /> Impassable</>}</div>
            <div className="map-frame"><NetworkMap roads={roads} incidents={overviewRoute.incident ? [overviewRoute.incident] : []} originUnit={overviewRoute.unit} active={activePage === 'overview'} demoMode={isDemoMode} /><div className="map-caption">{overviewRoute.pending
              ? 'Pending incident location is shown without an assigned unit. Re-optimize assignments after unit availability or road conditions change.'
              : isDemoMode ? 'Schematic route using the approximate Main Road-only graph (pink in the reference map); positions, weights, and passability are simulated. Not for real dispatch.' : 'Routes connect the assigned unit to the selected incident along connected road edges; red dashed marks an impassable route.'}</div></div>
          </> : <p className="empty-state">No incidents are currently assigned to a unit. Pending and resolved incidents are excluded.</p>}
        </div>
        <div className="panel incident-panel"><div className="panel-header"><div><h3>Priority queue</h3><p className="panel-subtitle">Unresolved incidents by urgency</p></div><button className="text-button" onClick={() => setActivePage('incidents')}>View all <ArrowUpRight size={14} /></button></div>
          {incidents.slice().sort((first, second) => priorities.indexOf(first.priority) - priorities.indexOf(second.priority)).slice(0, 4).map((incident) => <div className="queue-item" key={incident.id}><div className={`queue-symbol ${incident.priority.toLowerCase()}`}><AlertTriangle size={16} /></div><div className="queue-copy"><strong>Incident {incident.id}</strong><span>{incident.locationNodeName || getNodeName(incident.locationNodeId)} · {incident.status}</span></div><StatusPill tone={incident.priority.toLowerCase()}>{incident.priority}</StatusPill></div>)}
        </div>
      </section>
      <section className="bottom-grid"><div className="panel"><div className="panel-header"><div><h3>Recent incidents</h3><p className="panel-subtitle">Active records</p></div><button className="text-button" onClick={() => setActivePage('incidents')}>All incidents <ArrowDownRight size={14} /></button></div>{incidentsTable(incidents.slice(0, 4))}</div>
        <div className="panel"><div className="panel-header"><div><h3>Unit readiness</h3><p className="panel-subtitle">Current availability</p></div><button className="text-button" onClick={() => setActivePage('units')}>Manage <ArrowUpRight size={14} /></button></div><div className="unit-summary">{units.slice(0, 4).map((unit) => <div className="unit-row" key={unit.id}><span className="unit-icon"><Truck size={17} /></span><div><strong>{unit.name}</strong><small>Capacity {unit.capacity ?? '—'} · {unit.currentNodeName || getNodeName(unit.current_node_id ?? unit.currentNodeId)}</small></div><StatusPill tone={unit.status.toLowerCase()}>{unit.status}</StatusPill></div>)}</div></div>
      </section>
      <section className="panel activity-preview"><div className="panel-header"><div><h3>Latest activity</h3><p className="panel-subtitle">System log</p></div><button className="text-button" onClick={() => setActivePage('logs')}>View log <ArrowUpRight size={14} /></button></div>{logs.slice(0, 3).map((log) => <div className="compact-log" key={log.id}><span className="activity-marker" /><span>{log.text}</span><time>{log.time}</time></div>)}</section>
    </>
  }

  if (!authChecked) return <main className="login-shell"><section className="login-panel"><p className="login-subtitle">Checking staff session…</p></section></main>

  if (!isAuthenticated) return <main className="login-shell">
    <section className="login-panel">
      <div className="login-hero">
        <div className="brand-mark login-mark"><Activity size={22} /></div>
        <p className="eyebrow">MALOLOS CDRRMO</p>
        <h1>Flood Dispatch</h1>
        <p className="login-subtitle">Barangay Bulihan, Malolos · Dispatch decision-support prototype</p>
      </div>

      <div className="login-form-wrap">
        <form className="login-form" onSubmit={signIn}>
          <div className="login-input-row">
            {presentationMode
              ? <label className="login-field login-field-compact">
                  <span>Demo account</span>
                  <select aria-label="Demo account" value={demoActiveUserId} onChange={(event) => setDemoActiveUserId(event.target.value)}>
                    {activeDemoUsers.map((user) => <option key={user.id} value={user.id}>{user.email}</option>)}
                  </select>
                </label>
              : <label className="login-field login-field-compact">
                  <span>Staff username</span>
                  <input aria-label="Staff username" autoComplete="username" value={loginUsername} onChange={(event) => setLoginUsername(event.target.value)} placeholder="Enter your username" required />
                </label>}

            <label className="login-field login-field-compact">
              <span>Password</span>
              <input aria-label="Password" type="password" autoComplete="current-password" value={loginPassword} onChange={(event) => setLoginPassword(event.target.value)} placeholder="Enter your password" required />
            </label>
          </div>

          {loginError && <p className="login-error" role="alert">{loginError}</p>}

          <button className="button-primary login-submit" type="submit">
            Sign In Securely <ArrowRight size={16} />
          </button>
        </form>

        <div className="login-meta">
          {presentationMode
            ? <><p className="login-hint"><strong>Demo password:</strong> demo123</p><p className="login-disclaimer">Presentation mode only. This profile switcher is simulated and must not be used for real operations.</p></>
            : <p className="login-disclaimer"><strong>Real staff sign-in:</strong> accounts and sessions are checked against PostgreSQL, not the demo profile switcher. Resident reports are submitted from the public Bulihan portal without staff accounts.</p>}
        </div>
        <a className="resident-return-link" href={import.meta.env.BASE_URL}>Back to resident reporting</a>
      </div>
    </section>
  </main>

  return <div className="app-shell">
    {sidebarOpen && <button className="mobile-scrim" aria-label="Close navigation" onClick={() => setSidebarOpen(false)} />}
    <aside className={`sidebar ${sidebarOpen ? 'sidebar-open' : ''}`}><div className="brand"><div className="brand-mark"><Activity size={21} /></div><div><p className="brand-kicker">BULIHAN · MALOLOS</p><h2>Flood Dispatch</h2></div><button className="mobile-close" aria-label="Close navigation" onClick={() => setSidebarOpen(false)}><X size={20} /></button></div>
      <div className="sidebar-section"><span className="sidebar-label">WORKSPACE</span><nav className="nav">{navItems.map(({ id, label, icon: Icon }) => <button key={id} className={`nav-item ${activePage === id ? 'active' : ''}`} onClick={() => { setActivePage(id); setSidebarOpen(false) }}><Icon size={17} /><span>{label}</span>{id === 'incidents' && openIncidents > 0 && <span className="nav-count">{openIncidents}</span>}</button>)}</nav></div>
      <div className="sidebar-bottom"><div className="alert-level"><span className="alert-level-dot" /><div><small>OPERATIONAL STATUS</small><strong>{error ? 'Service issue' : isDemoMode ? 'Demo simulation' : 'Monitoring active'}</strong></div></div><div className="sidebar-foot"><span>Flood response support</span><span>Prototype · Local data</span></div></div>
    </aside>
    <main className="main-panel"><header className="topbar"><div className="topbar-title"><button className="mobile-menu" aria-label="Open navigation" aria-expanded={sidebarOpen} onClick={() => setSidebarOpen(true)}><Menu size={19} /></button><div><div className="breadcrumb">Operations <span>/</span> {pageTitle}</div><h1>{pageTitle}</h1></div></div><div className="topbar-tools">{presentationMode
      ? <label className="role-picker light-role-picker"><span>Demo profile</span><select aria-label="Switch demo profile" value={activeUser?.id || ''} onChange={(event) => changeActiveUser(event.target.value)}>{demoUsers.map((user) => <option key={user.id} value={user.id}>{user.name} · {user.role}</option>)}</select></label>
      : <div className="demo-user"><span className="user-avatar">{activeUser?.full_name?.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase()}</span><div><strong>{activeUser?.full_name}</strong><small>{activeRole}</small></div></div>}
      <button className="icon-button notification-button" title="Notifications" aria-label={`Notifications, ${notifications.filter((item) => !item.read).length} unread`} aria-expanded={notificationsOpen} onClick={toggleNotifications}><Bell size={18} />{notifications.some((item) => !item.read) && <i />}</button><button className="icon-button" title="Refresh data" aria-label="Refresh data" onClick={refresh}><RefreshCw size={18} /></button><button className="icon-button" title="Sign out" aria-label="Sign out" onClick={signOut}><LogOut size={17} /></button></div></header>
      {notificationsOpen && <aside className="notification-panel" aria-label="Notification center"><div className="panel-header"><div><h3>Notification center</h3><p className="panel-subtitle">Local prototype alerts</p></div><button className="icon-button" aria-label="Close notifications" onClick={() => setNotificationsOpen(false)}><X size={16} /></button></div>{notifications.map((notification) => <article className={`notification-item ${notification.read ? 'read' : ''}`} key={notification.notification_id}><span className="activity-marker" /><div><strong>{notification.title}</strong><p>{notification.message}</p><time>{notification.time}</time></div></article>)}{!notifications.length && <p className="empty-state">No notifications.</p>}</aside>}
      {isDemoMode && <div className="prototype-notice"><AlertTriangle size={14} /> Prototype mode: profiles and permissions are simulated locally; this is not secure authentication.</div>}
      <div className="page-content">{loading ? <div className="loading-state">Loading prototype data...</div> : pageContent()}<footer className="page-footer"><span>Decision support prototype · Dispatch decisions require authorized approval.</span><a className="resident-return-link" href={import.meta.env.BASE_URL}>Resident reporting</a><button onClick={() => setNotice('All prototype changes are stored in this browser only')}>Prototype information</button></footer></div>
    </main>
    {notice && <div className="toast" role="status"><Check size={17} />{notice}<button aria-label="Dismiss notification" onClick={() => setNotice('')}>×</button></div>}
    {modal && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setModal(false) }}>
      <section className="modal" role="dialog" aria-modal="true" aria-labelledby="incident-modal-title">
        <div className="modal-heading">
          <div><p className="eyebrow">Incident intake</p><h2 id="incident-modal-title">New incident</h2></div>
          <button className="icon-button" onClick={() => setModal(false)} aria-label="Close dialog">×</button>
        </div>
        <form onSubmit={addIncident}>
          <label>Barangay
            <select name="barangay" required defaultValue="">
              <option value="" disabled>Select a barangay</option>
              {demoBarangays.map((barangay) => <option key={barangay}>{barangay}</option>)}
            </select>
          </label>
          <label>Affected residents
            <input name="people_affected" type="number" min="1" step="1" required defaultValue="1" />
          </label>
          <p className="form-note">The selected Bulihan location is matched to the nearest mapped road-network node.</p>
          {canCoordinate ? <label>Report received by
            <select name="source" required defaultValue="Phone"><option>Phone</option><option>Message</option></select>
          </label> : <StaffCameraCapture photo={incidentPhoto} onCapture={setIncidentPhoto} />}
          <label>Urgency level
            <select name="urgency_level" defaultValue="Medium">
              {priorities.map((priority) => <option key={priority}>{priority}</option>)}
            </select>
          </label>
          <div className="modal-actions">
            <button type="button" className="button-secondary" onClick={() => setModal(false)}>Cancel</button>
            <button className="button-primary" type="submit" disabled={incidentSubmitting}>{incidentSubmitting ? 'Mapping location…' : <><Plus size={16} /> Add incident</>}</button>
          </div>
        </form>
      </section>
    </div>}
    {roadReportModal && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setRoadReportModal(false) }}>
      <section className="modal" role="dialog" aria-modal="true" aria-labelledby="road-report-modal-title">
        <div className="modal-heading"><div><p className="eyebrow">Road condition intake</p><h2 id="road-report-modal-title">Submit road report</h2></div><button className="icon-button" onClick={() => setRoadReportModal(false)} aria-label="Close dialog">×</button></div>
        <form onSubmit={submitRoadReport}>
          <label>Bulihan road segment
            <select name="edge_id" required defaultValue=""><option value="" disabled>Select a road segment</option>{roads.map((road) => <option key={road.id} value={road.id}>{road.name || `${getNodeName(road.from_node_id ?? road.fromNodeId)} → ${getNodeName(road.to_node_id ?? road.toNodeId)}`}</option>)}</select>
          </label>
          <label>Observed condition
            <select name="is_passable" required defaultValue="true"><option value="true">Passable</option><option value="false">Impassable</option></select>
          </label>
          <StaffCameraCapture photo={roadReportPhoto} onCapture={setRoadReportPhoto} />
          <p className="form-note">The report stays unverified and is excluded from routing until a coordinator reviews it.</p>
          <div className="modal-actions"><button type="button" className="button-secondary" onClick={() => setRoadReportModal(false)}>Cancel</button><button className="button-primary" type="submit" disabled={roadReportSubmitting}>{roadReportSubmitting ? 'Submitting…' : 'Submit for verification'}</button></div>
        </form>
      </section>
    </div>}
    {editingStaffUser && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !staffProfileSaving) setEditingStaffUser(null) }}>
      <section className="modal" role="dialog" aria-modal="true" aria-labelledby="staff-profile-modal-title">
        <div className="modal-heading"><div><p className="eyebrow">Staff account</p><h2 id="staff-profile-modal-title">Edit account</h2></div><button className="icon-button" type="button" onClick={() => setEditingStaffUser(null)} aria-label="Close dialog" disabled={staffProfileSaving}>×</button></div>
        <form onSubmit={saveStaffProfile}>
          <label>Full name<input name="full_name" autoComplete="name" maxLength="120" required defaultValue={editingStaffUser.full_name} /></label>
          <label>Username<input name="username" autoComplete="off" pattern="[A-Za-z0-9._-]{3,64}" required defaultValue={editingStaffUser.username} /></label>
          <label>Reset password (optional)<input name="password" type="password" autoComplete="new-password" minLength="12" /></label>
          <p className="form-note">Leave the password blank to keep it. A reset requires at least 12 characters and signs the staff member out of other sessions.</p>
          <div className="modal-actions"><button type="button" className="button-secondary" onClick={() => setEditingStaffUser(null)} disabled={staffProfileSaving}>Cancel</button><button className="button-primary" type="submit" disabled={staffProfileSaving}>{staffProfileSaving ? 'Saving…' : 'Save account'}</button></div>
        </form>
      </section>
    </div>}
  </div>
}

function NetworkMap({ roads, incidents, originUnit, active = true, demoMode = false }) {
  const startNodeId = originUnit?.current_node_id ?? originUnit?.currentNodeId
  const incidentLocation = incidents[0]?.location
  const incidentLocationNodeId = incidents[0]?.locationNodeId
  const originLocation = originUnit?.location
  const routeRoads = useMemo(() => {
    if (!demoMode) return roads
    const fixtures = getDemoRouteFixtures(startNodeId, incidentLocationNodeId, originLocation, incidentLocation, roads)
    return fixtures.length ? fixtures : roads
  }, [demoMode, roads, startNodeId, incidentLocationNodeId, originLocation, incidentLocation])
  const routeOptions = useMemo(
    () => optimizeMapRoutes(routeRoads, startNodeId, incidentLocationNodeId),
    [routeRoads, startNodeId, incidentLocationNodeId],
  )
  const [routeGeometries, setRouteGeometries] = useState({})
  const [routeGeometryError, setRouteGeometryError] = useState('')

  useEffect(() => {
    let cancelled = false

    const loadPathGeometry = async (route, edgeIds = route.edgeIds) => {
      if (!route || !edgeIds?.length) return null
      const edgeRecords = edgeIds.map((edgeId) => routeRoads.find((road) => String(road.id) === String(edgeId)))
      if (edgeRecords.some((road) => !road)) throw new Error('A route edge is missing from the current road network')
      const positionsByEdge = await Promise.all(edgeRecords.map((road) => api.getRoadGeometry(road)))
      if (positionsByEdge.some((positions) => !positions?.length)) {
        throw new Error('Road geometry is unavailable for one or more route edges')
      }
      return positionsByEdge.reduce((combined, positions) => {
        if (!combined.length) return [...positions]
        const [lastLatitude, lastLongitude] = combined[combined.length - 1]
        const [firstLatitude, firstLongitude] = positions[0]
        if (Math.abs(lastLatitude - firstLatitude) > 1e-7 || Math.abs(lastLongitude - firstLongitude) > 1e-7) {
          throw new Error('Road geometry edges do not connect at the route junction')
        }
        return [...combined, ...positions.slice(1)]
      }, [])
    }
    const reachesMapMarker = (position, marker) => {
      if (!Array.isArray(marker) || marker.length !== 2) return false
      const latitudeKm = (position[0] - marker[0]) * 111
      const longitudeKm = (position[1] - marker[1]) * 111 * Math.cos(marker[0] * Math.PI / 180)
      return Math.hypot(latitudeKm, longitudeKm) <= 0.05
    }

    const loadRouteGeometries = async () => {
      setRouteGeometries({})
      const routeEntries = [
        ['recommended', routeOptions.recommended],
        ['passable', routeOptions.passable],
        ['impassable', routeOptions.impassable],
      ]
      const results = await Promise.all(routeEntries.map(async ([type, route]) => {
        if (!route) return [type, null, null]
        try {
          const validEdges = route.edgeIds.every((edgeId, index) => {
            const road = routeRoads.find((item) => String(item.id) === String(edgeId))
            const expectedCondition = type === 'impassable' && String(edgeId) === String(route.blockedEdgeId)
              ? 'Impassable'
              : 'Passable'
            return road?.condition === expectedCondition
              && String(road.from_node_id ?? road.fromNodeId ?? road.from?.node_id ?? road.from?.nodeId ?? road.from?.id) === route.nodeIds[index]
              && String(road.to_node_id ?? road.toNodeId ?? road.to?.node_id ?? road.to?.nodeId ?? road.to?.id) === route.nodeIds[index + 1]
          })
          if (!validEdges || route.nodeIds.length !== route.edgeIds.length + 1) {
            throw new Error('Route no longer matches connected road edges from the assigned unit to the incident')
          }
          if (type === 'impassable') {
            if (!route.blockedEdgeId) return [type, null, null]
          }
          const positions = await loadPathGeometry(route)
          if (!reachesMapMarker(positions[0], originLocation)
            || !reachesMapMarker(positions.at(-1), incidentLocation)) {
            throw new Error('The road route cannot reach the assigned unit or selected incident marker')
          }
          return [type, positions, null]
        } catch (geometryError) {
          return [type, null, geometryError.message || 'Road geometry could not be loaded']
        }
      }))

      if (cancelled) return
      const geometries = Object.fromEntries(results.filter(([, positions]) => positions))
      if (geometries.recommended && geometries.passable
        && geometries.recommended.length === geometries.passable.length
        && geometries.recommended.every(([latitude, longitude], index) => (
          Math.abs(latitude - geometries.passable[index][0]) < 1e-7
          && Math.abs(longitude - geometries.passable[index][1]) < 1e-7
        ))) {
        delete geometries.passable
      }
      if (geometries.recommended && geometries.impassable) {
        geometries.impassable = removeOverlappingRouteSegments(
          geometries.impassable,
          geometries.recommended,
        )
        if (!geometries.impassable.length) delete geometries.impassable
      }
      setRouteGeometries(geometries)
      const routeError = results.find(([, , error]) => error)?.[2]
      const hasRoute = Object.values(routeOptions).some(Boolean)
      const hasRouteEndpoints = Array.isArray(originLocation) && Array.isArray(incidentLocation)
      setRouteGeometryError(routeError || (!hasRoute && hasRouteEndpoints
        ? 'No route available within the loaded road network. Add a connected, verified passable road segment.'
        : ''))
    }

    loadRouteGeometries()
    return () => { cancelled = true }
  }, [routeRoads, routeOptions, incidentLocation, originLocation, demoMode])

  const displayedRouteOptions = routeOptions
  const hasSimulatedBlockedRoute = routeOptions.impassable?.edgeIds.some((edgeId) => (
    routeRoads.find((road) => String(road.id) === String(edgeId))?.demoRouteFixture
  ))
  const routeLabels = {
    recommended: `Recommended route · shortest passable (${displayedRouteOptions.recommended?.distanceKm?.toFixed(2) ?? '—'} km)`,
    passable: `Passable · longer alternative (${displayedRouteOptions.passable?.distanceKm?.toFixed(2) ?? '—'} km)`,
    impassable: hasSimulatedBlockedRoute
      ? 'Simulated blocked route to the selected incident'
      : `Blocked route via impassable road edge ${routeOptions.impassable?.blockedEdgeId ?? '—'}`,
  }
  const routeStyles = {
    impassable: { color: '#c84d47', weight: 10, opacity: 1, dashArray: '8 7', lineCap: 'butt', lineJoin: 'round' },
    passable: { color: '#2875a0', weight: 10, opacity: 0.92, lineCap: 'round', lineJoin: 'round' },
    recommended: { color: recommendedRouteColor, weight: 6, opacity: 1, lineCap: 'round', lineJoin: 'round' },
  }
  const routeSegments = ['impassable', 'passable', 'recommended']
    .filter((type) => displayedRouteOptions[type] && routeGeometries[type]?.length)
  const unavailableRouteTypes = [
    !displayedRouteOptions.passable && 'longer passable alternative',
    !routeOptions.impassable && 'connected impassable route',
  ].filter(Boolean)
  const routeAvailabilityNote = displayedRouteOptions.recommended && unavailableRouteTypes.length
    ? `Loaded road data has no ${unavailableRouteTypes.join(' or ')} for this unit and incident.`
    : ''
  const routePanes = {
    impassable: 'blocked-route-pane',
    passable: 'alternative-route-pane',
    recommended: 'recommended-route-pane',
  }
  const routePaneOrder = [
    ['impassable', 410],
    ['passable', 420],
    ['recommended', 430],
  ]
  const viewportPositions = useMemo(() => [
    ...bulihanApproximateBoundary,
    ...Object.entries(routeGeometries).flatMap(([type, geometry]) => (
      type === 'impassable' ? geometry.flat() : geometry
    )),
    ...incidents.map((incident) => incident.location),
    originUnit?.location,
  ].filter((position) => (
    Array.isArray(position) && position.length === 2 && position.every(Number.isFinite)
  )), [routeGeometries, incidents, originUnit])
  return <>
    <p className="map-route-note">{BULIHAN_BOUNDARY_STATUS}. It is for visual reference only; do not use it to reject or geofence reports.</p>
    {routeGeometryError && <p className="map-route-error" role="status">{routeGeometryError}</p>}
    {routeAvailabilityNote && <p className="map-route-note" role="status">{routeAvailabilityNote}</p>}
    <MapContainer center={mapCenter} zoom={13} scrollWheelZoom={false} zoomControl>
      <MapResizeHandler active={active} />
      <MapViewport positions={viewportPositions} />
      <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' referrerPolicy="origin" url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" />
      <Polygon
        positions={bulihanApproximateBoundary}
        pathOptions={{ color: '#7659a4', weight: 3, opacity: 0.9, dashArray: '8 7', fillColor: '#7659a4', fillOpacity: 0.04 }}
      >
        <Tooltip sticky>{BULIHAN_BOUNDARY_STATUS}</Tooltip>
        <Popup>{BULIHAN_BOUNDARY_STATUS}. Display reference only; not a verified administrative boundary.</Popup>
      </Polygon>
      {routePaneOrder.map(([type, zIndex]) => routeSegments.includes(type) && (
        <Pane key={routePanes[type]} name={routePanes[type]} style={{ zIndex }}>
          {(type === 'impassable' ? routeGeometries[type] : [routeGeometries[type]]).map((positions, index) => (
            <Polyline key={`${type}-${index}`} positions={positions} pathOptions={routeStyles[type]}>
              <Popup>{routeLabels[type]}</Popup>
            </Polyline>
          ))}
        </Pane>
      ))}
      {incidents.map((incident) => <CircleMarker key={incident.id} center={incident.location} radius={incident.priority === 'Critical' ? 9 : 8} pathOptions={{ color: '#fff', weight: 2, fillColor: '#d94e48', fillOpacity: 1 }}>
        <Tooltip permanent direction="right" offset={[8, 0]}>{incident.barangay}</Tooltip>
        <Popup><strong>Incident {incident.id}</strong><br />{incident.barangay} · approximate barangay location<br />{incident.priority} urgency<br />Road location: {incident.locationNodeName || `Node ${incident.locationNodeId ?? 'not set'}`}</Popup>
      </CircleMarker>)}
      {originUnit?.location && <CircleMarker center={originUnit.location} radius={12} pathOptions={{ color: '#fff', weight: 3, fillColor: '#1769aa', fillOpacity: 1 }}>
        <Tooltip permanent direction="left" offset={[-8, 0]}>{originUnit.name} · assigned unit</Tooltip>
        <Popup><strong>{originUnit.name}</strong><br />{originUnit.currentNodeName || 'Bulihan road network'} · Point A</Popup>
      </CircleMarker>}
    </MapContainer>
  </>
}

function PageHeading({ title, subtitle, action }) {
  return <div className="page-heading"><div><p className="eyebrow">FLOOD RESPONSE · BULIHAN</p><h2>{title}</h2><p>{subtitle}</p></div>{action && <div className="heading-actions">{action}</div>}</div>
}

function Metric({ icon: Icon, label, value, valueTitle, valueClassName = '', trend, tone }) {
  return <article className="metric-card"><div className={`metric-icon ${tone}`}><Icon size={18} /></div><span className="metric-label">{label}</span><strong className={`metric-value ${valueClassName}`} title={valueTitle || undefined}>{value}</strong><span className="metric-trend">{tone === 'red' ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}{trend}</span></article>
}

export default App
