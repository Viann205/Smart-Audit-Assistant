# Vercel + Render setup

## 1. Deploy the worker to Render

Create a Render Web Service from this repository and set:

- Dockerfile: `Dockerfile.render-worker`
- Health check path: `/health`
- Environment: `RENDER_WORKER_SECRET=<long random secret>`

The worker listens on Render's `PORT` automatically. Its Docker image installs the Python dependencies for `model/score_api.py` as well as Poppler for document OCR.

## 2. Configure Vercel

Add these environment variables to the Vercel project:

- `RENDER_WORKER_URL=https://<worker-name>.onrender.com`
- `RENDER_WORKER_SECRET=<the exact worker secret>`
- `APP_PUBLIC_URL=https://<your-vercel-domain>.vercel.app`

`RENDER_WORKER_URL` is used for both document OCR and procurement transaction scoring. If you run scoring on a separate service, set `MODEL_SCORER_URL` to that service URL instead. The scorer endpoint is `/score`; it requires the same shared secret (`RENDER_WORKER_SECRET`, or `MODEL_SCORER_SECRET` when using a separate scorer).

Redeploy Vercel after changing environment variables.

## 3. Shared callback secret

The Vercel callback endpoint is `/api/documents/worker-callback`.

It accepts worker callbacks only when `RENDER_WORKER_SECRET` matches on both services.

## 4. Current architecture

- Vercel receives uploads and writes document state.
- Vercel sends procurement transaction files to Render's `/score` endpoint; the worker runs `model/score_api.py` and returns the model result.
- Vercel sends document files and metadata to Render's `/process` endpoint.
- Render uses Linux Poppler and Tesseract WASM.
- Render uses Python and `model/requirements.txt` for procurement scoring.
- Render calls Vercel with the OCR/extraction result.
- Vercel stores the result and serves it to the UI.

Both services still need a shared durable storage solution for production. The current `storage/` directory is local filesystem storage and is not shared across Vercel functions or worker restarts.
