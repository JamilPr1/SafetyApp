# Arfa Safety App (Pakistan) — PRD

## Problem statement
Bilingual (Urdu RTL / English) family safety app with two modes: School Van & Family Tracking, and Hajj/Umrah Group Tracking. Full plan: `/app/plan/plan.md`.

## Architecture
- Backend: FastAPI + MongoDB. All app routes in `/app/backend/arfa.py` (mounted from `server.py`), prefix `/api`.
- Frontend: Expo Router. Screens in `/app/frontend/app`, shared code in `/app/frontend/src` (`api.ts`, `auth.tsx`, `i18n.tsx`, `ui.tsx`, `location.ts`, `MapView.tsx`, `hooks.ts`, `theme.ts`).
- Auth: email + password, Argon2 hashes, JWT bearer (7 days), token in SecureStore. Login lockout: 5 wrong tries = 15 min.
- Map: OpenStreetMap + Leaflet inside a WebView/iframe (no map key needed; works in preview, Expo Go and builds).
- Live updates: polling every 10 s (vans, group, alerts). Location sent every 30 s while app is open.
- Photos: Emergent Object Storage via backend, served by short-lived signed link.
- Push: Emergent managed relay (`send_push` inside `emit`). `EMERGENT_PUSH_KEY=placeholder` until deploy.

## Implemented (Dec 2026, Phase 1)
- Language picker, onboarding slides, consent, register (role: parent/driver/pilgrim), login, +92 phone normalisation.
- Parent: children CRUD + photo, register van, driver code + family invite code (text + QR), route stops placed on map with 150 m zones.
- Driver: join van by code, start/end trip, phone acts as tracker, Boarded / Got off per child.
- Alerts: trip started/ended, approaching/arrived at stop, boarded/dropped, SOS, lost, I'm OK, missed check-in. In-app feed + push relay.
- Pilgrim: create/join group, members, leader removes members, leader views medical cards, meeting points on map, itinerary, opt-in location sharing (off by default), landmarks, "I'm Lost".
- SOS tab: SOS, I'm OK, scheduled check-ins, SMS composer fallback, one-tap emergency numbers (15/1122/999/998).
- Offline: cached reads, queued location/SOS/check-in sent on reconnect, offline banner.
- Privacy: role-scoped access, last positions and alert coordinates erased after 72 h, Delete my data, privacy/terms screen.
- Light/dark theme, Urdu Nastaliq font with RTL layout.

## Known limits / not verified
- Phone push cannot work in preview or Expo Go; needs Publish + build, and Android needs the user's `google-services.json` (not provided yet; `expo.android.googleServicesFile` not set).
- Location is foreground only. Locked-screen tracking is Phase 2.
- Map tiles need internet; offline map tiles are Phase 2.
- Object storage has no delete API: deleted photos become inaccessible but the file stays in storage.
- Privacy/terms text is a plain-language summary, not lawyer-reviewed (Pakistan / Saudi PDPL).

## Backlog
- P1: `google-services.json` for Android push; verify push on a real build.
- P2: background tracking, offline map tiles, Urdu voice prompts, phone OTP, web admin dashboard.
- P3: hardware GPS trackers, Bluetooth nearby mode, trip history reports, store listing assets.
