# Launch checklist for the owner

Do these steps once, before real students use Switchback. Each step says where to click.
Never paste a secret into a chat, an email or GitHub. Secrets go into Vercel only.

Vercel settings live at: vercel.com, project `switchback2`, Settings, Environment Variables.
After any change to a variable, redeploy: Deployments, the top Production row, the three dots,
Redeploy.

## 1. Google sign-in (replaces email links in production)

Production has no email service, so the sign-in page shows only the Google button once these are
set. Only addresses in `INSTRUCTOR_EMAILS` get in.

1. Open console.cloud.google.com and create a project named Switchback.
2. APIs and Services, OAuth consent screen: choose External, fill in the app name and your email,
   save. Publish the app (no review is needed for sign-in only).
3. APIs and Services, Credentials, Create credentials, OAuth client ID, type Web application.
4. Authorized redirect URI: `https://switchback2.vercel.app/api/auth/callback/google`
5. Copy the client ID and client secret into Vercel (Production):
   `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET`.
6. Check `INSTRUCTOR_EMAILS` in Vercel holds the Google address you sign in with.
7. Redeploy, open `/signin` and sign in with Google.

## 2. A separate database for previews

Today preview builds and production share one database. Until this step is done, preview builds
skip database changes, so a preview of a branch with a new migration shows errors. Production is
not affected.

1. In Supabase, create a second free project named `switchback-preview`. Save its database
   password in your password manager.
2. Project Settings, Database, Connection string. Copy the Transaction pooler string (port 6543)
   and the Session pooler string (port 5432).
3. In Vercel, add these for the Preview environment only:
   - `DATABASE_URL`: the Transaction pooler string plus `?pgbouncer=true&connection_limit=1`
   - `DIRECT_URL`: the Session pooler string
   - `PREVIEW_HAS_OWN_DATABASE`: `1`
4. Edit the existing `DATABASE_URL` and `DIRECT_URL` so they apply to Production only.
5. Supabase Free allows two active projects. This uses both.

## 3. Rotate the secrets shared in chat

`AUTH_SECRET`, `ENCRYPTION_KEY` and the Supabase database password appeared in a chat earlier.
Replace all three before real student data arrives.

1. `AUTH_SECRET`: on your computer run `npx auth secret`, or use any 32+ character random string.
   Put the new value in Vercel (Production). Effect: every instructor session and every learner
   sign-in resets. Students type their name and email again and land on their saved work.
2. `ENCRYPTION_KEY`: run
   `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` and put the value
   in Vercel (Production). Effect: a stored Canvas token stops working (connect Canvas again on the
   Canvas connection page). Switchback makes a new LTI signing key by itself and publishes it at
   the same JWKS address, so Canvas needs no change.
3. Database password: Supabase, Project Settings, Database, Reset database password. Then update
   the password inside `DATABASE_URL` and `DIRECT_URL` in Vercel (Production).
4. Redeploy and open `/api/health`. It should answer `{"ok":true}`.

Do this step before USU installs the LTI tool.

## 4. Smaller settings

- `PRIVACY_CONTACT_EMAIL` in Vercel: the address students write to about their data. The privacy
  page shows it. Redeploy after setting it.
- Anthropic key (only when you use one-click AI drafts): set a monthly spend limit in
  console.anthropic.com, Settings, Limits.
- LTI connection page: remove the LMS entry named "Test" when USU gives you the real client ID.
- Keep-alive: the GitHub workflow "Keep alive" calls `/api/health` once a day so Supabase Free
  does not pause the database. It starts working once this branch is on `main`. GitHub turns
  scheduled workflows off after 60 days with no commits. GitHub emails you first, and one click
  on the Actions tab turns it back on.

## 5. Backups

- Dashboard, Data and backup, Download a backup. The file holds your lessons, Trails, learners,
  answers, scores, posts and notes. No tokens or keys.
- The file contains student records. Keep it in USU-approved storage (for example USU Box), not
  in personal cloud storage or email.
- Download one at the end of each week of a live course and before deleting anything large.
- Supabase Free keeps no downloadable backups. This file is the backup.
- There is no restore button. Restoring from the file is a manual job for a developer.

## 6. Student record requests (FERPA)

- Dashboard, Data and backup, Delete a learner record. Search by name or email, then delete.
- The delete removes the name, email, answers, scores, posts and notes for good.
- A score already in Canvas stays in Canvas. Old backup files still hold the record. Delete or
  replace those files too when a student asks for removal.

## 7. Before the first real class

- Ask USU IT or the Registrar's office to read `/privacy` and the AI report policy (class note
  text goes to Anthropic with names removed, only when you click the button).
- Ask the USU Disability Resource Center for one screen reader pass on a lesson.
- Run one full lesson on the real YouTube player in Chrome and Safari.
- Canvas: follow `LTI-SETUP.md` with the USU Canvas admin.

## Limits to know

- Rate limits: 2,000 joins per 10 minutes per network address, 20 discussion posts per minute per
  learner, 6 backups per hour, 5 sign-in emails per 15 minutes per email. A whole campus behind
  one network address shares the join limit.
- A learner who opens a lesson from Canvas stays signed in for 24 hours, then Canvas signs them
  in again on the next click. Share-link learners stay signed in for 180 days.
- "Turn off" on the LTI connection page stops launches and score sync from one LMS at once and
  deletes nothing.
