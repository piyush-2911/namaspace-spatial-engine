# Round 2 implementation and handoff

Checked 7 December 2026 on `round2-features`. This branch has not been deployed. The interface and routing software are implemented; a real-room walking demonstration still needs better reconstructed floor geometry and physical measurements.

## Feature status

| Feature | Implementation and verification |
| --- | --- |
| Exploration | Own living-room splat, keyboard/touch controls and saved viewpoints; browser-tested |
| POIs | Click reconstructed surfaces, name/category/aliases, edit/delete, local persistence and JSON sharing; creation, editing and persistence browser-tested |
| Search | Normalized trigram index, substring/token matches, name ranking and floor/category filters; browser and automated tests |
| Minimap | Color projection from captured splat centers, position/heading, POIs, floor selector and route; desktop and 390 × 844 layout inspected |
| Pathfinding | Dijkstra on 8-neighbor floor grids; unknown/outside cells blocked, no diagonal corner cutting; 40 random cases checked against an independent Bellman-Ford reference |
| Walking | Floor following, swept movement collision checks, start selection, follow/pause/resume/cancel, remaining distance and arrival; playback tested on an isolated synthetic grid |
| Multiple floors | Explicit verified connection polylines between floor grids; automated forward/reverse/one-way connection tests; no multi-floor capture yet |
| Packaging | Capture-specific allowlist, matching scene hashes, asset manifest; both packaging tools tested with the own-capture model |

Initial POIs are explicitly **Viewpoints** derived from camera presets. They are not object segmentation or verified walking destinations. Export local edits to share them; they are not automatically published.

## Current geometry limitation

`tools/build_navigation.py` estimates one floor using deterministic RANSAC on lower captured splat points, projects obstacle-height points and reserves clearance around blocked/unobserved cells. It does not build replacement rooms or fill missing floor.

Capture 3 has 770,025 Gaussians; the estimator retains 336,427 points and finds 9,379 floor inliers. Its 4,095-cell map has **zero clear walking cells** after clearance. These are estimator results, not certified physical geometry. Reflections, floaters, floor orientation and sparse coverage limit the result. The UI shows a position map and refuses routes instead of inventing them.

`metersPerUnit` is null. Distances and extraction/clearance thresholds use reconstruction units, not measured human dimensions. Do not mark unknown cells clear or a draft map reviewed just to obtain routes.

## Run and test

From the repository root:

```sh
python -m http.server 8766 --bind 127.0.0.1 --directory docs
node viewer/test-movement.mjs
node viewer/test-spatial.mjs
```

Open `http://127.0.0.1:8766/`. Python 3 and a current Node.js are sufficient for the checked-in viewer/tests; no npm installation is needed. Python reconstruction/package tools additionally require NumPy.

To test playback, serve the repository root and open `/viewer/ui-fixture.html`. Choose Test destination, Navigate, then Walk route. Expect an 8-unit path around the blocked center, ending at camera position `(4.5, 1.6, 4.5)`. Pause holds the camera; Resume reaches the destination; Clear removes the route. This development-only synthetic grid renders no room and is excluded from the website package. Never use it as reconstruction evidence.

## Label and share places

1. In Label, pick a visible reconstructed surface. Review the marker; a splat hit may be a floater, so relocate it if necessary.
2. Enter name, category, aliases and floor, then save.
3. After a reviewed map exists, use a clear floor position beside the object as its standing destination. Marker and standing destination are separate.
4. Export places, then share/commit the JSON with its matching scene. Set `scene.json`'s `pois` field to its path for publication.

Imports validate version, scene hash, fields, floor references and destinations. Imports/Restore replace browser-local data after confirmation. Export first to retain edits. Storage failures are reported and export remains available.

## Navigation contract

The JSON contains `version: 1`, the model SHA-256 as `sceneId`, `status` (`draft` or `reviewed`), `metersPerUnit`, `floors` and `links`.

Each floor has an orthonormal world frame (`origin`, `axisX`, `axisZ`, `up`), map minimum, `cellSize`, dimensions, positive `eyeHeight` and `bodyRadius`, and string rows of `cells`. `1` means observed floor with body clearance already applied by the geometry pipeline; `0` means blocked/unknown. Optional RGB `mapColors` represent captured appearance. Limits: 20 floors, 250,000 total cells.

Connections specify endpoint floor/cell coordinates, `verified: true`, optional `bidirectional`, and captured/reviewed `points` in **eye-position world coordinates**. First/last points must meet endpoint cell centers plus eye height. The verification flag is a reviewer assertion, not an automatic obstacle test. Inspect connection paths for stairs, headroom and obstacles before publication. The solver minimizes grid-edge and connection-polyline length: this is graph optimality, not a claim of the shortest physical path in an incomplete building scan.

## Next capture workflow

The user will provide connected-room footage and dimensions. Preserve originals privately until publication permission is confirmed.

1. Record overlapping footage through every doorway, both sides of each connection, floor edges, corners and stairs if applicable. Tie measurements to visible endpoints.
2. Reconstruct using the own-capture notebook, retaining camera transforms/logs. Do not mix models/cameras from different runs.
3. Calibrate with measured endpoints and check an independent distance. Derive floor/collision geometry; use measured body clearance instead of this capture's unit thresholds.
4. Package matching files, review the map, label rooms and assign valid standing destinations. Additional floors need separate derived grids and verified connections.
5. Check room, doorway, obstacle-detour, unreachable and applicable multi-floor routes against footage/measurements; record performance on named hardware/browser configurations.

```sh
python tools/package_scene.py --splat path/to/own.splat --cameras path/to/cameras.json --output preview-dist --title "Our captured space"
python tools/build_navigation.py --scene preview-dist/scene.json --root preview-dist
```

The generator writes `navigation.json` beside the scene. Set the scene's `navigation` field to that path. Optional packager arguments `--navigation` and `--pois` carry matching JSON into subsequent packages. Imported geometry remains a draft until reviewed.

## Clean website package

```sh
python tools/package_web.py --source docs --output ../work/round2-web
```

Choose an output directory that does not exist. The tool copies only the selected scene's model parts, optional spatial data, viewer and renderer dependencies, and creates an asset hash manifest. Test fixtures and old benchmark models are excluded. This does not deploy the site.

Historical benchmark binaries/notebooks remain in the repository and history. They are not valid Round 2 input. Prepare an owned-data submission branch/package and resolve the previously documented benchmark licensing issue before publication; do not present the entire historical repository as original capture data.

## Remaining submission work

- Connected-room capture, measurements, reliable floor/collision geometry and physical validation.
- Real-room route demonstration; multi-floor claims only with corresponding evidence.
- Final-scene quality and browser-performance measurements; test-fixture results are not room benchmarks.
- Shareable own raw/test data and capture manifest, updated five-page SOP/abstract and dated license/service-terms audit.
- Actual compute usage. This viewer calls no reconstruction API; do not invent API charges.
- A 3–5 minute demo narrated by a team member, matching the final build.
- Final branch/commit, master links document, public-link checks and current organizer deadline confirmation; the original November schedule needs rechecking.

AR is optional and not implemented. No new GPU training or public deployment was performed for these viewer changes.
