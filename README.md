# Asteroid Belt and Mining Explorer

Interactive 3D asteroid belt app that fetches live data from public APIs. Orbits come from the MPC catalog, economic values from Asterank, and telescope frames from the Skymorph / NEAT archive.

Live site: [https://atalayx42.github.io/asteroid-belt-explorer/](https://atalayx42.github.io/asteroid-belt-explorer/)

## Run locally

On Windows, double-click `start.bat` or run:

```bash
node server.js
```

Then open [http://localhost:8787](http://localhost:8787) in the browser.

On first launch the server downloads the MPC catalog and writes it to `cache/belt.json`. Later launches reuse that cache.

## GitHub Pages

The `public/` folder is a static site and is published from the `gh-pages` branch. GitHub Pages serves the bundled belt catalog, and the browser calls the Asterank APIs directly, because those endpoints allow CORS. The local Node server is only needed for development.

## Data sources

- MPC: `https://www.asterank.com/api/mpc`
- Asterank: `https://www.asterank.com/api/asterank`
- Skymorph search: `https://www.asterank.com/api/skymorph/search`
- Skymorph image: `fast_image`, falling back to `image`

If the archive has no frame, the app says so; it never uses a fake telescope image.

## Controls

- Drag to rotate the scene, scroll to zoom
- Click an asteroid to select it
- Play / Pause, speed slider, and Reset Camera
- Search box at the top, or quick picks such as Ceres, Vesta, Eros, and Psyche
