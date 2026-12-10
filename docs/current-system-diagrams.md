# Current System Diagrams

These diagrams describe the implementation after the route-weight and active-route changes. They are editable Mermaid sources for updating the thesis figures; they do not modify the attached PDFs.

## System Architecture

```mermaid
flowchart LR
    Resident[Resident]
    SuperAdmin[Super Administrator]
    Coordinator[Coordinator]
    Responder[Field Responder / Dispatcher]
    Admin[Administrator]

    UI[React + Vite frontend\nPublic report portal and staff views]
    API[Node.js + Express API]
    Optimizer[Dijkstra route engine\nHungarian assignment engine]
    DB[(PostgreSQL\nIncidents, units, roads, dispatches, routes, logs)]
    RoadData[Approved road data import\npopulates distance_km and edge geometry]
    MapServices[OpenStreetMap tiles / stored road-edge geometry]
    DemoStore[(Browser localStorage\nDemo users, notifications, sample data)]

    Resident --> UI
    SuperAdmin --> UI
    Coordinator --> UI
    Responder --> UI
    Admin --> UI
    UI --> API
    API --> Optimizer
    Optimizer <--> DB
    API <--> DB
    RoadData --> DB
    UI --> MapServices
    UI -. Demo mode only .-> DemoStore
```

The optimizer runs inside the Node backend in this repository; there is no separate Python/Flask service. The public resident portal uses private report-tracking codes and does not create resident accounts. Staff authentication uses PostgreSQL-backed password hashes and HttpOnly sessions; API role checks and staff account administration are implemented for the local prototype. Presentation-mode authentication, role switching, notifications, and sample data use browser storage and are not secure operational accounts. The Super Administrator must be created locally with the bootstrap command. This is not a production deployment, and no SMS/email notification gateway is configured.

## Entity-Relationship Diagram

```mermaid
erDiagram
    USER o|--o{ INCIDENT : reports
    USER ||--o{ DISPATCH : assigns
    USER o|--o{ SYSTEM_LOG : performs
    USER ||--o{ AUTH_SESSION : signs_in
    RESCUE_UNIT o|--o{ USER : assigned_dispatcher
    ROAD_NODE ||--o{ RESCUE_UNIT : locates
    ROAD_NODE ||--o{ INCIDENT : locates
    ROAD_NODE ||--o{ ROAD_EDGE : starts
    ROAD_NODE ||--o{ ROAD_EDGE : ends
    RESCUE_UNIT ||--o{ DISPATCH : receives
    INCIDENT ||--o{ DISPATCH : responds_to
    DISPATCH ||--o{ ROUTE : records
    ROAD_EDGE ||--o{ ROAD_REPORT : receives
    USER ||--o{ ROAD_REPORT : submits
    USER o|--o{ ROAD_REPORT : verifies
    USER ||--o{ STAFF_NOTIFICATION : receives
    INCIDENT o|--o{ STAFF_NOTIFICATION : concerns

    USER {
        int user_id PK
        string full_name
        string username UK
        string password_hash
        string role
        boolean is_active
        int unit_id FK
    }
    AUTH_SESSION {
        int session_id PK
        int user_id FK
        string token_hash UK
        timestamp expires_at
    }
    RESCUE_UNIT {
        int unit_id PK
        string unit_type
        int current_node_id FK
        int capacity
        string status
    }
    INCIDENT {
        int incident_id PK
        int reported_by FK
        int location_node_id FK
        int people_affected
        string urgency_level
        string status
        string reporter_name
        string reporter_contact
        string need_type
        string landmark
        string verification_status
        string rejection_reason
        string tracking_code_hash
    }
    ROAD_NODE {
        int node_id PK
        string node_type
        double latitude
        double longitude
    }
    ROAD_EDGE {
        int edge_id PK
        int from_node_id FK
        int to_node_id FK
        double distance_km
        GeoJSON geometry_geojson
        boolean is_passable
    }
    DISPATCH {
        int dispatch_id PK
        int unit_id FK
        int incident_id FK
        int assigned_by FK
    }
    ROUTE {
        int route_id PK
        int dispatch_id FK
        double total_distance
        json node_ids
        json edge_ids
        string status
    }
    SYSTEM_LOG {
        int log_id PK
        int user_id FK "nullable for public resident submissions"
        string action_type
    }
    ROAD_REPORT {
        int road_report_id PK
        int edge_id FK
        int reported_by FK
        int verified_by FK
        boolean is_passable
        string verification_status
        timestamp expires_at
    }
    STAFF_NOTIFICATION {
        int notification_id PK
        int user_id FK
        int incident_id FK
        string title
        string message
        timestamp read_at
    }
```

`unit_type`, `distance_km`, route path arrays, and route status are added by `backend/migrations/002_weighted_edges_and_route_paths.sql`; `people_affected` is added by migration 001; `barangay`, `location_latitude`, and `location_longitude` are added by migration 003; `geometry_geojson` is added by migration 004; and staff authentication, public-report, notification, and road-report fields are added by migration 005. Staff accounts store a full name, username, password hash, role, active state, and optional dispatcher unit assignment; `auth_session` stores hashed session tokens. The Super Administrator is created locally with the bootstrap command and can manage staff accounts and use coordinator capabilities. Public resident reports do not create user accounts: reporter contact details and a hashed private tracking code are stored on the incident, and public report submissions may have a null `reported_by` and system-log `user_id`. This is a local prototype, not a production deployment.

Incident coordinates identify the resident's reported point, while `location_node_id` is the nearest road-network node used for route calculations. This repository does not include a road-network import pipeline; an authorized data import must populate positive `road_edge.distance_km` values and GeoJSON LineStrings that match each edge's endpoint nodes. Operational routing requires verified road and unit data; the bundled database archive does not provide operational records.

## Map route semantics

In database mode, routing uses only connected road edges whose current effective status is verified Passable and whose imported `distance_km` is valid. Unknown, expired, conflicting, and Impassable edges are excluded. Route geometry comes from stored edge LineStrings; missing paths or geometry are not filled with guessed street routes or straight-line connectors. Units route from their stored road-node location; the system does not use or claim live unit GPS positions. Route changes on active dispatches are proposals, and coordinator confirmation is required before a proposal changes a confirmed route.

Presentation mode uses an isolated, approximate graph for the pink Main Road category in `Bulihan Standard Map.pdf`. The PDF supplies category labels, not surveyed node coordinates or connectivity: demo node positions, connections, distances, and passability are simulated placeholders and are not for operational dispatch. The graph is intentionally limited to its represented connected roads; there is no OSRM route-finding or all-streets fallback, so disconnected locations remain unreachable. Supported demo endpoint pairs use explicit schematic route fixtures for the recommended, alternative, and blocked-route display. The geometry is not claimed to follow the actual road surface.

Coordinator overview and dispatch map selectors include pending incidents for location inspection; an unassigned incident shows only its location. Recommendations are generated on request and use only verified, pending incidents, available units with sufficient capacity, and verified Passable routes. The coordinator reviews and confirms assignments; the backend rejects infeasible pairings or a dispatch without a passable path. Newly verified incidents do not automatically trigger a new dispatch recommendation.
