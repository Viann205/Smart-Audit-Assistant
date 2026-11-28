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

This creates both the document table and the `auth_users` table. To import the
existing local auditor accounts (including their current password hashes and
lockout state) once, run `npm run db:migrate-auth-users` from the application
directory. The importer does not print hashes and leaves any existing Neon
account with the same email unchanged. Keep `storage/auth/users.json` out of Git.

New accounts and password resets use Neon through `npm run create-user -- <email-or-username>`.
Ensure `DATABASE_URL` is configured in the local `.env.local` file and in the
Vercel project's environment variables, then redeploy the app.

## Vercel Blob setup

1. Open the Vercel project.
2. Add a Blob store.
3. Copy `BLOB_READ_WRITE_TOKEN` into Vercel environment variables.
4. Redeploy.

## Security

The Neon password included in the original setup message was exposed in chat and terminal history. Rotate it in the Neon console before production deployment, then update `DATABASE_URL`.

The Blob implementation currently uses public access. If evidence documents contain sensitive audit data, switch to private Blob access and signed URLs before production.
