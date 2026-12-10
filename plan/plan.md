# Arfa Safety App – Build Plan

A bilingual (Urdu / English) family safety app for Pakistan with two modes: School Van & Family Tracking, and Hajj/Umrah Group Tracking.
It offers live location sharing, boarding confirmations, stop alerts, SOS, emergency medical cards and offline fallbacks. Its limits are stated plainly: a phone that is switched off cannot be tracked.

## Who it's for
- **Parents / guardians**: register children, vans and drivers, follow trips live, and get alerts.
- **Family members**: join a trip with an invite code and only view it.
- **Van drivers**: share the van's location, confirm when each child boards or gets off, and press SOS.
- **Pilgrim group leaders**: create a group, set meeting points and the daily schedule, and see every member.
- **Pilgrims (often elderly)**: join by code, keep a medical card, see the group on a map, and press "I'm Lost / Help".

## Core features and experience
**Account & setup**
- Language choice (اردو / English) on the first screen. The full layout mirrors for Urdu, and the language can be changed later in Settings.
- Onboarding screens explain location sharing, emergency contacts and privacy, followed by an explicit consent screen.
- Before the phone asks for location permission, the app explains why it needs "Always-On Location for safety".
- Email + password sign-up. The user picks a role: parent, driver or pilgrim. The phone number is stored in +92 format.
- Profile with up to 3 emergency contacts. Settings list region emergency numbers (Pakistan 15 / 1122, Saudi 999 / 998) that call with one tap.

**School van mode**
- Add children (name, photo, age, medical notes). Only the parent who added a child can see that child.
- Register a van (vehicle ID, plate, driver phone). The driver joins with a van code shown as text and a QR code.
- Create a route with ordered stops (Home, School…) and times. Stops are placed on the map, and each stop gets a circular alert zone.
- The driver starts the trip and the van's location is sent about every 30 seconds. Parents see the van moving on the map along with the stops and the children on board.
- The driver taps "Boarded" or "Got off" for each child, and parents see the change instantly.
- Automatic alerts: van started, approaching a stop, arrived at a stop, child boarded, child dropped off, trip ended.
- Trip sharing by invite code. Family members can view the trip but cannot control it.
- SOS for the driver and the parent. It sends the last location with an "EMERGENCY!" alert to all guardians.

**Hajj / Umrah mode**
- The leader creates a group, which gets a join code. Members join with the code. The leader can remove members.
- Each pilgrim fills in a profile and a medical card (blood type, allergies, conditions, up to 3 emergency contacts). The leader can view members' cards, and each pilgrim's own card is viewable offline.
- Group map of Makkah / Madinah with built-in landmarks (Kaaba / Masjid al-Haram, Masjid an-Nabawi, Mina, Arafat, Muzdalifah, Jamarat). Each member chooses whether to share their location (off by default).
- The leader sets meeting points (name, time, map pin), which appear for everyone.
- Daily schedule / itinerary (Tawaf, transport, prayers), set by the leader.
- "I'm Lost / Help" button marks the pilgrim's last GPS point and alerts the whole group. Everyone sees a highlighted pin with that person's name.

**Alerts**
- A live Alerts tab inside the app shows every event as it happens.
- Real phone push notifications for SOS, lost-pilgrim, boarding and stop alerts. They only start working after the app is published and a phone build is made. Android also needs a Firebase `google-services.json` file from you.

**Offline resilience**
- If the connection drops, location points and SOS / Lost alerts are queued and sent automatically when the phone is back online.
- Emergency SMS fallback opens the phone's SMS app pre-filled with the user's coordinates, addressed to their saved contacts.
- "I'm OK" check-in button, plus scheduled check-ins. Guardians or the leader are alerted when a check-in is missed.
- Last-known positions, landmarks, meeting points, the itinerary and the medical card stay viewable offline.
- A clear in-app notice explains that phones that are off or offline show only their last-known position.

**Privacy & safety**
- Only the people who need to see data can see it (parent ↔ their children, group members ↔ their group, a driver ↔ their own van).
- Location history is deleted automatically 72 hours after a trip ends.
- "Delete my data" in Settings. In-app privacy policy and terms screens.
- No ads and no sharing with third parties.

## User flow
1. Choose a language, go through onboarding and give consent.
2. Sign up and choose a role.
3. **Parent**: add a child, add a van, create a route, then share the van code with the driver and the invite code with family.
4. **Driver**: join the van with its code, start the trip, confirm boarding and drop-off, press SOS if needed.
5. **Parent or family member**: watch the live map and get alerts.
6. **Pilgrim**: create or join a group, fill in the medical card, view the map, meeting points and schedule, and tap Help if lost.

Bottom tabs: **Map · Alerts · SOS (large, red-orange, centre) · Settings**. A profile icon is always in the header.

## UI/UX feel
- Calm and trustworthy, in Pakistani flag green (#006600) and white, with a warm orange used only for alerts and SOS. Light and dark mode.
- Large text (16–18) and large buttons (at least 48) for elderly users. High contrast (WCAG AA).
- Clean sans-serif for English and Noto Nastaliq Urdu for Urdu, with text boxes sized to fit Nastaliq.
- Clear icons: home, school, van, mosque / Kaaba, hotel, SOS. Friendly family imagery in onboarding and empty states.

## Implementation phases
**Phase 1 – MVP (built now)**
Everything listed under Core features above: both modes, accounts and roles, live maps, boarding, stop alerts, SOS / Lost, medical card, meeting points, itinerary, invite codes, in-app alerts, push notifications (wired up and active after a build), offline queue, SMS fallback, check-ins, Urdu / English with mirrored layout, privacy controls and data deletion.

**Phase 2**
- Location tracking in the background with the screen locked. This requires a native build and cannot run in Expo Go.
- Downloadable offline map tiles for Makkah, Madinah and Mina.
- Urdu voice prompts ("You have arrived at Arafat").
- Phone OTP verification by SMS.
- Simple web admin dashboard for active trips and SOS alerts.

**Phase 3**
- Integration with hardware GPS trackers.
- Bluetooth beacon "nearby" mode.
- Trip history reports.
- Store-ready screenshots in both languages and store listing text.
- Release builds via the Publish button.

## Assumptions
- Sign-in is email + password, as you chose. Phone OTP is moved to Phase 2 because it needs a paid SMS provider.
- Both alert types are included: live in-app alerts work right away in the preview, and phone push starts working after publishing and building.
- In the preview and Expo Go, live location is shared while the app is open. Full locked-screen tracking comes in Phase 2.
- Maps use the phone's standard map (Google on Android, Apple on iOS). Offline mode in Phase 1 shows cached data and landmarks, not downloaded map tiles.
- The driver joins a van with a code. The driver's phone is used as the van's tracker.
- Each pilgrim's location sharing is off until they turn it on.
- Child photos are stored in secure cloud storage, not on the device.
- No payments in this version. PKR is assumed if payments are added later.
- The automated tests, README and deployment notes are part of the build. Store builds (Android and iOS) are produced through the Publish button. Your own Google Play and Apple Developer accounts are needed only to submit to the stores.
- These privacy measures follow privacy-by-design and are not legal advice. Legal review is still needed for Saudi (PDPL) data before launch.
