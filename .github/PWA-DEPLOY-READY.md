# SKYSHIFT ARENA IV — PWA deployment

GitHub Pages is configured to use GitHub Actions.

The installable web app is built from the Vite production output in `dist/`.
Deployment workflow: `.github/workflows/deploy-pwa.yml`.

Expected project URL:
https://hediherdiawan.github.io/SKYSHIFT-ARENA-IV/

The PWA caches only its same-origin application shell and static assets.
Multiplayer API, Firebase and WebSocket requests are intentionally not cached.
