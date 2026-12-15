# Lifts

A personal powerlifting log that works offline on iPhone.

## Put it online with GitHub Pages
1. Make a new repository and upload everything in this folder (keep the folders as they are).
2. In the repository: Settings, Pages, Source "Deploy from a branch", branch `main`, folder `/ (root)`, Save.
3. Open the address GitHub shows (https://YOUR-NAME.github.io/REPO/) in Safari on the iPhone.
4. Share button, "Add to Home Screen". Open it from the home screen from now on.
5. Settings (gear on the Workout tab), "Import Strong CSV", pick your Strong export.

Your training data never goes into the repository. It stays on the phone.
Back up from Settings every week or two.

## Updating
With every change:
1. Change `VERSION` in `sw.js` (for example `lifts-v18`).
2. Set `APP_VERSION` in `js/version.js` to the same value.
3. Add an entry at the top of `changelog.json` with that version, the date and plain-language lines about what changed. What's new shows only the entries the last update brought, so if a version never reached the phone, fold its lines into the new entry.

In the app, tap **Check for updates** at the top of any tab. It installs the new version, reloads, and the changes show under **What's new**. Your logged workouts stay on the phone through updates.
