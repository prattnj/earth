# earth

Google Earth + onX: customized for myself.

A self-hosted 3D globe web app built on [CesiumJS](https://cesium.com/platform/cesiumjs/).
Pan / zoom / tilt around a 3D world with toggleable layers.

## Features

- **3D globe** with world terrain (Cesium World Terrain via Cesium Ion)
- **Base maps**: Satellite (Cesium Ion world imagery, Esri fallback) and Topographic (Esri World Topo Map)
- **Overlays** (toggle + opacity):
  - **Land ownership** - BLM Surface Management Agency (US federal / state / private), with a color key
  - **Trails** - hiking routes from OpenStreetMap (Waymarked Trails)
  - **Parcels** - Utah and Arizona property boundaries (zoom in to see them); click a parcel for its details
  - **Labels** - place names and borders (Esri), on by default
- **Place search** via Nominatim (OpenStreetMap geocoder)
- **Compass** (top right) - shows north; click to reset to north-up
- **Elevation readout** (bottom right) - terrain elevation under the cursor (needs an Ion token)
- **Starting view** - about 100 miles across, centered on your location (fallback: north-central Utah)

## Controls

The controls are based on [Google Earth's](https://support.google.com/earth/answer/148115). Zoomed out past
500 km, dragging spins the globe freely like a ball, so north can end up in any direction.

| Action | Mouse / touch | Keyboard |
|---|---|---|
| Pan | Left-drag (flick to glide) | Arrow keys |
| Zoom | Mouse wheel, pinch, or double-click to zoom in | `+` / `-`, Page Up / Page Down |
| Tilt | Shift+drag or middle-drag: up tilts toward the horizon, down returns to top-down. Shift+wheel, or two fingers up/down | Shift+Up / Down |
| Rotate | Shift+drag or middle-drag sideways, or twist two fingers | Shift+Left / Right |
| Zoom with automatic tilt | Right-drag: down zooms in, up zooms out | |
| Look around from where you are | Ctrl+drag | |
| North up | Click the compass | `n` |
| Top-down | Click the tilt button under the compass | `u` |
| North up and top-down | | `r` |
| Stop moving | Click | Space |

Hold Alt with the keyboard controls to move more slowly. Rotating and tilting pivot around the point
under the cursor, or the middle of the view when zoomed out to the globe. The horizon stays level, and
the camera stays at least 80 m above the terrain.

## Parcel data

**Utah:** boundaries and basic details for the whole state come from UGRC. Owner names come from each
county's own map service, looked up when you click: currently Salt Lake, Utah, Davis and Weber.
Other counties show the state's details and a link to county records where there is one. To add owner
names for another county, add an entry to `UTAH_COUNTY_SOURCES` in `src/lib/parcels.ts`.

**Arizona:** all 15 counties have boundaries and owner names. Ten come from the county's own map
service. Apache, Greenlee, La Paz, Yavapai and Yuma use the copy published by the Arizona Department
of Water Resources (ADWR), which can be a few years old and is marked as such in the parcel window.
The ADWR copy is also the fallback when a county's service is down. It has no parcels for the far
north of Apache County (above about 35.7 degrees N). Counties are configured in
`src/lib/arizonaParcels.ts`.

## Stack

React + TypeScript + Tailwind (Vite), CesiumJS, served by nginx in Docker.

## Configuration

| Env var | Purpose | Default |
|---|---|---|
| `PORT_EARTH` | Port the container listens on | `8080` |
| `CESIUM_ION_TOKEN` | Free [Cesium Ion](https://ion.cesium.com/) access token. Enables 3D terrain + best satellite imagery. Without it the app falls back to Esri imagery on a flat ellipsoid. | *(empty)* |

The token is injected at **container startup** (written to `/config.js`), so it is not baked into the image.

## Run with Docker

```sh
PORT_EARTH=8080 CESIUM_ION_TOKEN=your-token docker compose up -d --build
```

Or manually:

```sh
docker build -t earth .
docker run -d --name earth \
  -e PORT_EARTH=$PORT_EARTH \
  -e CESIUM_ION_TOKEN=your-token \
  -p ${PORT_EARTH}:${PORT_EARTH} \
  earth
```

## Local development

```sh
npm install
npm run dev
```

For terrain/imagery in dev, copy `config.example.js` to `public/config.js` and paste your Ion token into it.
`public/config.js` is ignored by git and Docker, so the token stays local.

## Notes

- Land ownership and trail coverage are effectively US-focused; satellite imagery is worldwide.
- Browsers only allow geolocation over HTTPS or on `localhost`; over plain HTTP the starting view uses the Utah fallback.
- Tile services (BLM, Waymarked Trails, Esri, UGRC, ADWR, counties) are free public endpoints - be gentle with them.
