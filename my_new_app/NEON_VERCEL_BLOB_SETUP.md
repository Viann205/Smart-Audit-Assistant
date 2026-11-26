# Neon PostgreSQL + Vercel Blob setup

## Required Vercel environment variables

```text
DATABASE_URL=<Neon pooled connection string>
BLOB_READ_WRITE_TOKEN=<token created by Vercel Blob>
RENDER_WORKER_URL=https://<worker>.onrender.com
RENDER_WORKER_SECRET=<shared worker secret>
APP_PUBLIC_URL=https://<Vercel app domain>
```

## Neon setup

Set `DATABASE_URL` to the Neon pooled connection string. It should include:

```text
sslmode=require
```

Run the migration locally or from a deployment shell:

```powershell
$env:DATABASE_URL="<pooled Neon connection string>"
npm run db:migrate
```

## Vercel Blob setup

1. Open the Vercel project.
2. Add a Blob store.
3. Copy `BLOB_READ_WRITE_TOKEN` into Vercel environment variables.
4. Redeploy.

## Security

The Neon password included in the original setup message was exposed in chat and terminal history. Rotate it in the Neon console before production deployment, then update `DATABASE_URL`.

The Blob implementation currently uses public access. If evidence documents contain sensitive audit data, switch to private Blob access and signed URLs before production.
