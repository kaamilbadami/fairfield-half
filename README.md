# Fairfield Half

A mobile-first social fitness app for a small running group training for the June 6, 2027 Fairfield Half Marathon. Everyone follows their own training plan. The app tracks weekly promises, not who runs the most.

## What's included

- Individual mileage and lifting-session goals for each Monday–Sunday week, editable at any time.
- Simple run, lift and rest-day check-ins; no sets/reps or GPS required.
- Private invite-code groups (including groups of 5+), individual progress, activity feed, kudos and editable activity history.
- Race countdown, home-screen installation and a responsive mobile layout.
- Local demo with clearly labeled fictional data; it never sends demo activity to a server.

## Try the demo

No API keys or dependencies needed. From the repo folder:

```sh
npm run dev
```

Open http://localhost:8000. Alternatively, use any static file server pointed at `docs`. Demo data is saved to the current browser only. Demo mode is **not** a live group.

```sh
npm test
npm run build
```

## Configure actual shared data

1. Create a new [Supabase](https://supabase.com/) project in your account.
2. In its SQL Editor, run `supabase/schema.sql` once. It creates the tables and authenticated RPC functions. It does not contain any personal data.
3. Enable email/password auth in Supabase Authentication. Use your deployed URL as the Site URL (and add your local preview URL to allowed redirects if testing signups locally). Supabase may require email confirmation; consider configuring custom SMTP before inviting the group so confirmation emails get delivered to everyone.
4. Copy the project's HTTPS URL and **public publishable key** (or legacy public `anon` key). Never use a service-role key, database password or `sb_secret_` key in this app.
5. Choose a deployment route below. When correctly configured, the app shows account creation/sign-in, not the fictional demo. Create your group, copy the invite link, and use a separate email account to test joining it and cross-device activity syncing before inviting friends.

### Vercel (recommended for a private repository)
Import this GitHub repository in your Vercel account as a new Hobby project. The included `vercel.json` specifies the static build and output directory. Add these build environment variables:

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`

Deploy, then put the live site URL into Supabase Authentication URL Configuration. Redeploy if environment values change. Hobby hosting and Supabase's free-tier limits are subject to their current terms.

### GitHub Pages (public repository alternative)
In GitHub repository Settings → Pages, set Source to Deploy from a branch, branch `main`, folder `/docs`. To connect real storage, set `window.FAIRFIELD_CONFIG` in `docs/config.js` to your project URL and only its public publishable/anon key. These two values are designed to be public; the backend enforces access. Do not commit anything else from your Supabase credentials. The site will be public to load, but group records require sign-in and membership. This route may require a public repository or a qualifying GitHub plan.

## Privacy and scope

All five tables have row-level security enabled and direct client permissions revoked. Authenticated RPCs derive the caller from `auth.uid()`; only same-group data is returned, and only the caller's own goals/check-ins are editable. A high-entropy invite code is the membership gate. All group members can share the invite code. Do not post it publicly.

This version has automatic Strava sync but no Apple Health integration, training prescriptions, push notifications, money stakes, password reset UI or admin-managed training plans. The home-screen app uses HTTPS and caches its static shell, but live group data requires a network connection. Account and group deletion can be handled through Supabase administration. The code is not a substitute for testing the live backend and its security before broad use.

## Automatic database updates (existing Fairfield Half project)

The original schema was applied manually to the existing hosted database. Do not rerun `schema.sql` on that project. It remains a complete bootstrap script for a new project; only incremental changes belong in `supabase/migrations/`.

Connect the existing Supabase project to this GitHub repository in Project Settings → Integrations. Use repository root (`.`) as the working directory and enable deployment from `main`. The account-start migration is safe to rerun because it uses CREATE OR REPLACE FUNCTION. Future migrations must use new timestamped files; never edit migrations that have already been applied. The app shows database compatibility in Settings → App updates.

## Release updates

Every user-facing release must update `docs/release.js` with its UTC release timestamp. Commit that marker after the other release files (or atomically with them). If a release requires a database migration, the migration must update `public.fairfield_schema_version()` to its 14-digit timestamp and the release marker must require that version. Never report a migration as ready until the authenticated status RPC confirms it. The app polls the deployed release marker on launch, on focus, and every minute while visible. A newer version automatically reloads the signed-in app when the device is online and no dialog, form input or save is active. A manual Refresh option remains if automatic reload is deferred; repeated reloads for the same release are throttled. The timestamp represents the version's release stamp, not the actual hosting deploy completion time.

## Strava sync (owner only)
 
The official Strava application is registered. Its client ID and secret are set only in Supabase Edge Function secrets. Do not put either secret or any OAuth token into GitHub. Set Strava's Authorization Callback Domain to `rkngalzxcybsfmbzhiet.supabase.co`. The callback is `https://rkngalzxcybsfmbzhiet.supabase.co/functions/v1/fairfield-strava/callback`. The production Supabase GitHub integration deploys the migration and the configured Edge Function. The migration sets up a half-hourly background sync and six-day cache purge using pg_cron and pg_net. The production project URL in the cron migration must be changed for other projects.

After creating an account and joining a group, connect Strava (required), grant read-only activity permission, and return to Fairfield Half to set your first weekly goals. Existing connected users with goals skip setup; disconnected users must reconnect to return to the dashboard, but can still access Settings and sign out. The designated Strava app owner (athlete 86929126) must connect first; the callback attempts to register the webhook. If it fails, select Finish sync setup in Settings. After it succeeds, other members can connect once. Background sync, event reconciliation and historical week fetches only return imported running data to its authenticated owner. The group snapshot is unchanged. Manual entries on Strava count. Fairfield Half no longer accepts new manual runs, including via its legacy RPCs after migration 20270101214500. Previously saved runs remain visible and deletable, but are not added to Strava mileage. Lift and rest check-ins are unchanged. Older weeks fetch from Strava on demand. Disconnect revokes tokens and deletes the cache. The privacy notice is at docs/privacy.html. Do not share imported or derived mileage with other users without explicit permission from Strava. The new Strava API base URL must be configured before June 1, 2027 (set STRAVA_API_BASE in Edge Function secrets after it becomes available Jan 4).

Before inviting friends, verify in Supabase that migration 20270101213000 and function fairfield-strava deployed, verify webhook registration and cron runs, connect the owner's account, compare synced runs with Strava, test an edit/deletion and disconnect/reconnect. No personal account/billing secrets are required by the browser.


## Product roadmap

Fairfield Half is the group's first challenge, not necessarily its permanent identity. Prioritize a reliable, low-friction experience for the five friends before expanding scope.

### Near term — Fairfield Half
- Validate onboarding, iPhone installation, Strava sync and daily check-ins with the group.
- Add opt-in push notifications and personalized reminders for incomplete daily check-ins; avoid duplicate reminders.
- Evaluate durable daily accountability tracking and shared run-completion check-ins only if Strava's data-sharing rules permit them. Keep imported running statistics private.

### Later — reusable group challenges
- Allow groups to create named challenges with start/end dates, personal goals, daily or weekly check-ins, progress and reminders.
- Support running consistency, lifting consistency, daily accountability, group mileage (subject to data permissions), monthly 5Ks, steps and future races.
- Explore non-fitness challenges: screen time, reading, sleep consistency, focused work, savings and skill practice. Use manual check-ins where appropriate; keep sensitive individual metrics private by default.
- Consider a broader app name only after the group demonstrates sustained engagement. Preserve existing accounts, groups and challenge history during any transition.

These are planned ideas, not implemented features. Prioritize based on actual group usage and feedback.
