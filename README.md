# Into the Woods

First called Land Map. The web address, saved-data name and backup format still say `land-map`. Do not change those: phones would lose sight of their saved places, and old backups would not load.

An offline property map for an Android phone. It is a plain web page with no build step: open `index.html` from any web server that uses https.

- `config.js`: the easy things to change (pin types, tree list, statuses).
- `states.js`: maps, property lines and posting rules for Vermont and New Hampshire.
- `outlines.js`: state shapes for the single-state view. `search.js`: finding a property by address or ID.
- `share.js`: what may go into a file for other people, and how files are merged.
- `forage.js`: foraging spots: past harvests, resting, avoid zones.
- `sugar.js`: maple tap counts and sap line problems.
- `seasons.js`: hunting season dates, typed in by hand from each state's guide. Update it every year.
- `land.js`: wetland, flood and soil layers for Vermont and New Hampshire.
- `rescue.js`: writes full backups, and shows a way out if the app cannot start. It depends on no other file.
- `app.js`: the screens. `geo.js`: distances, areas, survey and sign math. `files.js`: GPX, KML, GeoJSON and parcel downloads. `db.js`: storage on the phone.
- `sw.js`: keeps the app available offline. **Run `node release.mjs` before every publish.** It raises the version and records a fingerprint of each file. Without it, phones refuse the update and keep the old copy. A new file must be added to `FILES` in `sw.js`.
- Tests: `node --test tests/*.mjs`

Pins, photos, property lines and backups stay on the device. **Do not add backup files, addresses or owner names to this folder if it is public.**

Moving the app to a different web address starts it empty. Make a backup first, then merge it at the new address.

Maps and parcels: Vermont Center for Geographic Information (VCGI), NH GRANIT, NH Department of Revenue Administration (parcels, for planning only and not for legal use), U.S. Geological Survey, Vermont Agency of Natural Resources (wetlands, river corridors), FEMA (flood zones) and USDA NRCS (soils). Map display: Leaflet (license in `vendor/`).
