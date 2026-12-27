# CircleUp Member Web

React + TypeScript + Vite web application for CircleUp members.

## Location Sharing

Location Sharing lets authenticated group members share their live position with a selected group for a bounded duration.

### Overview
- Route: `/location` (protected by `ProtectedRoute` inside `AppLayout`).
- Feature directory: `src/features/location/`
  - `api/locationApi.ts` — typed REST client for all 5 group-scoped Location Service endpoints.
  - `websocket/locationStompClient.ts` — dependency-free STOMP 1.2 WebSocket client.
  - `hooks/useLocationSharing.ts` — session lifecycle, geolocation throttling, expiry timer, and STOMP synchronization.
  - `components/LiveLocationMap.tsx` — interactive Leaflet map with live member markers and popups.
  - `components/LocationShareControls.tsx`, `LocationGroupSelector.tsx`, `LiveMemberList.tsx`, `LiveMemberCard.tsx`.
  - `pages/LocationPage.tsx` — page container integrating group selection, controls, map, and member list.

### REST & WebSocket Architecture
All requests use the same-origin `/api` architecture (proxied by Vite in local dev and routed by NGINX in Docker):

- **REST endpoints** (via shared `httpClient`, which manages JWT auth headers and refresh):
  - `POST /api/location/groups/{groupId}/sessions/start`
  - `POST /api/location/groups/{groupId}/sessions/stop`
  - `GET /api/location/groups/{groupId}/sessions/me`
  - `PUT /api/location/groups/{groupId}/coordinates`
  - `GET /api/location/groups/{groupId}/live`
- **WebSocket / STOMP 1.2**:
  - Endpoint: `ws(s)://<host>/api/location/ws`
  - Topic: `/topic/groups.{groupId}.location`
  - Authentication: Sends the in-memory access token in the STOMP `CONNECT` `Authorization: Bearer <token>` header. JWTs are never placed in URL query parameters or logged.
  - Events handled: `LOCATION_UPDATED`, `SESSION_STOPPED`, `SESSION_EXPIRED`.
  - Reconnection: Bounded automatic reconnect (up to 5 attempts, 3s delay). Re-reads the latest access token, re-subscribes active groups, and refreshes `GET /live` to reconcile any missed events.
  - Clean `DISCONNECT`: Sends a headerless, zero-payload `DISCONNECT\n\n\0` frame compatible with Spring's `StompDecoder`.

### Map Technology & Attribution
- Built with **Leaflet** (`leaflet`) and **React Leaflet** (`react-leaflet`).
- Uses **OpenStreetMap** raster tiles (`https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png`) with required attribution:
  `© OpenStreetMap contributors` (`https://www.openstreetmap.org/copyright`).
- Invalid or out-of-range coordinates (`NaN`, `Infinity`, `lat` outside `[-90, 90]`, `lng` outside `[-180, 180]`) are filtered out before rendering.
- Bounds auto-fit once per unique set of active member IDs to avoid jitter zooming during live updates.
- Current user is rendered with a violet pin (`(You)`) and other members with teal pins. Popups show display name, last update time, accuracy, and expiry time.

### Browser Geolocation Requirements
- Requires user permission for browser location access (`navigator.geolocation.watchPosition`).
- Browsers allow geolocation on **HTTPS** origins and **`http://localhost`** / `http://127.0.0.1` for local development.
- Coordinate updates are throttled to at least **2.5 seconds** between requests (`DEFAULT_MIN_UPDATE_INTERVAL_MS = 2500`) with an in-flight guard to avoid overlapping calls.
- Sharing stops automatically when the session expires (both client-side timer and backend `SESSION_EXPIRED` broadcast) or when the user clicks **Stop sharing**, immediately removing their marker.

### Local Development
1. Ensure the CircleUp backend stack (including `circleup-location` and `circleup-gateway` on port `8085`) is running and healthy.
2. In `frontend/member-web`:
   ```bash
   npm ci
   npm run dev
   ```
3. `vite.config.ts` proxies `/api/location/ws` (with `ws: true`) and `/api` to the configured gateway target.
4. Open `http://localhost:5173/location`, sign in as a group member, select a group, and allow location permission when starting a share.

### Verification Commands
```bash
npx vitest run
npx tsc --noEmit
npm run build
```
