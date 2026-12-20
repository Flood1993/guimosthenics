# Guimosthenics

Workout planner and progress tracker. It's an installable web app (PWA): no build step, no
backend, no Apple developer account. Once installed on the iPhone Home Screen it runs
full-screen and works offline.

## Features
- **Workout**: start one of your predefined workouts and log it. Every exercise is listed with its
  progress, and the current one is expanded with an input for each set: reps, reps and kg, or
  seconds, depending on the exercise. Next to each set is what you did last time in the same
  workout (or in another one, if it's new to this workout); tap it to log the same again. Every
  keystroke is saved, so an unfinished workout is still there when you reopen the app.
- **Calendar**: a month view of past workouts. Tap a day to see its exercises, sets and notes, or
  to edit them.
- **DB → Exercises**: name, description, targeted muscles and what to log for each set (reps, reps
  with weight, or time). An exercise that is already in use is archived instead of deleted.
- **DB → Workouts**: predefined workouts, created in two steps.
  1. *Pick* the exercises. The bar at the top shows which muscle groups are targeted, and the
     default sort puts exercises that fill untargeted groups first.
  2. Set the name, *number of sets* and *order*. You get a warning when two exercises in a row
     share a muscle, and *Suggest order* looks for an order with fewer of those overlaps.
- **DB → ⚙︎**: export or import a single JSON backup, and edit the muscle groups.

## Install on iPhone (free)
Safari has to load the app once over HTTPS. After that it runs from the Home Screen, offline.
The easiest free host is GitHub Pages:

1. Push this repo to GitHub. Then go to **Settings → Pages → Deploy from branch**, pick
   `main` and `/ (root)`.
2. On the iPhone, open `https://<user>.github.io/guimosthenics/` in **Safari**.
3. Tap **Share → Add to Home Screen**.
4. Always open the app from the Home Screen icon. iOS keeps a Home Screen app's storage, but
   it can clear storage for sites that are only visited in Safari.

Your workout data stays on the phone. The host only serves the static files.

## Run on your local network
Useful for trying changes on the phone before deploying them. These commands are for Linux with the
`ufw` firewall, and assume a `192.168.1.x` network; adjust the addresses to yours.

1. Find the laptop's IP address (`192.168.1.16` below):
   ```bash
   ip -4 -br addr
   ```
2. Open the port, only to devices on the local network:
   ```bash
   sudo ufw allow from 192.168.1.0/24 to any port 8000 proto tcp
   ```
3. Start the server from the root of this repo:
   ```bash
   python3 -m http.server 8000 --bind 192.168.1.16
   ```
4. On the phone, connected to the same Wi-Fi, open `http://192.168.1.16:8000`.
5. When you're done, stop the server with `Ctrl+C` and close the port. The rule survives reboots
   until you delete it:
   ```bash
   sudo ufw delete allow from 192.168.1.0/24 to any port 8000 proto tcp
   ```

Keep in mind:
- It doesn't work offline: that needs HTTPS, and this is plain HTTP.
- Data is stored per address, so this version doesn't share workouts with the deployed one, and
  starts empty again if the laptop's IP changes. Use Export / Import backup to copy them.
- While the server runs, anyone on the network can read the whole folder, including `.git`.

## Moving to a new phone
In the old phone, go to **DB → ⚙︎ → Export backup** and save the file to Files / iCloud Drive, or
AirDrop it. Install the app on the new phone, then **DB → ⚙︎ → Import backup**.

## Data format
`localStorage["guimosthenics:data"]`, which has the same content as the export file:
```json
{
  "app": "guimosthenics", "version": 2,
  "muscles": ["Chest", "Back", "..."],
  "exercises": [{ "id": "e1", "name": "Pull-up", "description": "…", "muscles": ["Back", "Biceps"],
                  "type": "reps | weight | time" }],
  "plans": [{ "id": "p1", "name": "Full body A",
              "entries": [{ "id": "…", "exerciseId": "e1", "sets": 3 }] }],
  "sessions": [{ "id": "…", "planId": "p1", "name": "Full body A", "date": "2026-12-17",
                 "done": true, "notes": "",
                 "entries": [{ "id": "…", "exerciseId": "e1", "notes": "",
                               "sets": [{ "reps": 8, "kg": null, "sec": null }] }] }],
  "meta": { "lastExport": "…" }
}
```
`plans` are the predefined workouts and `sessions` the ones actually done. Version 1 data and
backups are upgraded automatically; the original is kept in
`localStorage["guimosthenics:data-v1-backup"]`.

## Local development
```sh
python3 -m http.server 8000   # then open http://localhost:8000
```
Updates: the service worker serves from its cache and refreshes in the background, so a new
deploy appears the second time you open the app.
