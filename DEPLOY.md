# Deploying Switchback (free tier: Vercel Hobby plus Supabase Free)

## 1. Supabase (database)

1. Sign in at supabase.com and choose New project. Name: `switchback`. Region: West US.
   Save the database password somewhere safe.
2. Turn off the unused Data API: Project Settings, then Data API, then switch off
   "Enable Data API". Switchback talks to the database directly. (Row Level Security is also
   enabled on every table by a migration as a second lock.)
3. Click Connect at the top of the project page. Under "Connection string" copy two values and
   replace `[YOUR-PASSWORD]` in each:
   - Transaction pooler (port 6543). This becomes `DATABASE_URL`. Add
     `?pgbouncer=true&connection_limit=1` to the end.
   - Session pooler (port 5432). This becomes `DIRECT_URL`. Do not use "Direct connection":
     it needs IPv6, which Vercel builds lack.

## 2. Vercel (hosting)

1. Sign in at vercel.com with GitHub and choose Add New, then Project. Import `cubdavid/switchback`.
2. Before clicking Deploy, open Environment Variables and add:

| Name                | Value                                       |
| ------------------- | ------------------------------------------- |
| `DATABASE_URL`      | Transaction pooler string from step 1       |
| `DIRECT_URL`        | Session pooler string from step 1           |
| `AUTH_SECRET`       | 32 random bytes, base64                     |
| `ENCRYPTION_KEY`    | 32 random bytes, base64 (a different value) |
| `INSTRUCTOR_EMAILS` | Your email address                          |
| `SEED_DEMO`         | `1` (adds the demo lesson at `/l/demo`)     |

3. Click Deploy. The build applies database migrations, seeds the demo lesson and builds the app.
4. Open `https://<your-project>.vercel.app/l/demo`.

## 3. Instructor sign-in (optional until you need the dashboard)

The demo lesson is public. Signing in needs one of these, added as Vercel environment variables,
followed by a redeploy:

- Email links: `EMAIL_SERVER` (an SMTP URL) and `EMAIL_FROM`. A Gmail account with an app
  password works at no cost: `smtp://you%40gmail.com:APP_PASSWORD@smtp.gmail.com:587`.
- Google sign-in: `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET` from a Google Cloud OAuth client
  with redirect URI `https://<your-project>.vercel.app/api/auth/callback/google`.

## Notes

- Before real students: follow `LAUNCH.md` (Google sign-in, a separate preview database, secret
  rotation, backups).
- Only the production build runs migrations. A preview build runs them only when the Preview
  environment has its own database and `PREVIEW_HAS_OWN_DATABASE=1`.

- Supabase Free pauses a project after about a week with no activity. The "Keep alive" GitHub
  workflow calls `/api/health` once a day to prevent this. Open the Supabase dashboard and click
  Restore if the site shows a database error anyway.
- Rotate `AUTH_SECRET` and `ENCRYPTION_KEY` before real student data arrives if the values
  were ever shared in a chat or email.
- Migrations run on every deploy with `prisma migrate deploy`, which never deletes data.
