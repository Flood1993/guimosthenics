# Guimosthenics

Workout planner and progress tracker. It's an installable web app (PWA): no build step, no
backend, no Apple developer account. Once installed on the iPhone Home Screen it runs
full-screen and works offline.

## Features
- **Exercises**: an editable library with name, description and muscles targeted. An exercise
  that is already used in workouts is archived instead of deleted, so its history is kept.
- **Workout builder**: two columns. *Selected* holds this workout's exercises; tap one to log
  sets (reps / +kg / seconds) and notes, and to see what you did last time. *All exercises*
  shows each exercise's last date and how many times you did it in the past 30 days, 90 days
  and year. The bar at the top shows which muscle groups are covered, and the default sort
  puts the exercises that fill uncovered groups first.
- **Calendar**: a month view of past workouts. Tap a day to see its exercises, sets and notes.
- **Data**: export or import a single JSON backup. You can also edit the muscle groups here.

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

## Moving to a new phone
In the old phone, go to **Data → Export backup** and save the file to Files / iCloud Drive, or
AirDrop it. Install the app on the new phone, then **Data → Import backup**.

## Data format
`localStorage["guimosthenics:data"]`, which has the same content as the export file:
```json
{
  "app": "guimosthenics", "version": 1,
  "muscles": ["Chest", "Back", "..."],
  "exercises": [{ "id": "…", "name": "Pull-up", "description": "…", "muscles": ["Back", "Biceps"] }],
  "workouts": [{ "id": "…", "date": "2026-12-17", "notes": "",
                 "entries": [{ "id": "…", "exerciseId": "…", "notes": "",
                               "sets": [{ "reps": 8, "kg": null, "sec": null }] }] }],
  "meta": { "lastExport": "…" }
}
```

## Local development
```sh
python3 -m http.server 8000   # then open http://localhost:8000
```
Updates: the service worker serves from its cache and refreshes in the background, so a new
deploy appears the second time you open the app.
