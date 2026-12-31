# earth

Google Earth + onX: customized for myself.

A self-hosted 3D globe web app built on [CesiumJS](https://cesium.com/platform/cesiumjs/).
Pan / zoom / tilt around a 3D world with toggleable layers.

## Features

- **3D globe** with world terrain (Cesium World Terrain via Cesium Ion)
- **Base maps**: Satellite (Cesium Ion world imagery, Esri fallback) and Topographic (Esri World Topo Map)
- **Overlays** (toggle + opacity):
  - **Land Ownership** - BLM Surface Management Agency (US federal / state / private), with a color key
  - **Trails** - hiking routes from OpenStreetMap (Waymarked Trails)
  - **Map Labels** - place names and borders (Esri), on by default
- **Place search** via Nominatim (OpenStreetMap geocoder)
- **Compass** (top right) - shows north; click to reset to north-up
- **Elevation readout** (bottom right) - terrain elevation under the cursor (needs an Ion token)
- **Starting view** - about 100 miles across, centered on your location (fallback: north-central Utah)

## Controls

| Action | Input |
|---|---|
| Pan | Left-drag |
| Zoom | Mouse wheel / pinch |
| Rotate + tilt around the point under the cursor | Shift+left-drag, Ctrl+left-drag, right-drag, or middle-drag |

The horizon stays level, and the camera stays at least 80 m above the terrain.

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
- Tile services (BLM, Waymarked Trails, Esri) are free public endpoints - be gentle with them.
