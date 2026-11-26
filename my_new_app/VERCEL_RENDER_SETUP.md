# Vercel + Render setup

## 1. Deploy the worker to Render

Create a Render Web Service from this repository and set:

- Dockerfile: `Dockerfile.render-worker`
- Health check path: `/health`
- Environment: `RENDER_WORKER_SECRET=<long random secret>`

The worker listens on Render's `PORT` automatically.

## 2. Configure Vercel

Add these environment variables to the Vercel project:

- `RENDER_WORKER_URL=https://<worker-name>.onrender.com`
- `RENDER_WORKER_SECRET=<the exact worker secret>`
- `APP_PUBLIC_URL=https://<your-vercel-domain>.vercel.app`

Redeploy Vercel after changing environment variables.

## 3. Shared callback secret

The Vercel callback endpoint is `/api/documents/worker-callback`.

It accepts worker callbacks only when `RENDER_WORKER_SECRET` matches on both services.

## 4. Current architecture

- Vercel receives uploads and writes document state.
- Vercel sends the original file and metadata to Render.
- Render uses Linux Poppler and Tesseract WASM.
- Render calls Vercel with the OCR/extraction result.
- Vercel stores the result and serves it to the UI.

Both services still need a shared durable storage solution for production. The current `storage/` directory is local filesystem storage and is not shared across Vercel functions or worker restarts.
