# Hager Case Study Library

A private media-buying knowledge base: **Industry → Projects → Experiments → Evidence and learnings**, with
a separate, curated public library and per-client shares.

- **Experiment editor** with sections A–L: context, problem definition, diagnosis & hypothesis, setup,
  before/after metrics with automatic (honest) comparison, changes made + a change log that keeps edit
  history, screenshot evidence before and after the change, side-by-side comparison, analysis, follow-ups
  and references.
- **Industry workspaces** (research, customer insights, competitors, offers, creative insights, projects,
  experiments, learnings, open questions), **Creative Library** (with side-by-side comparison),
  **Market Research** (observations kept apart from interpretations), **Learnings & Insights**.
- **Publishing**: public and client versions are separate copies containing only what you tick, with a
  sensitive-content check, preview, explicit confirmation, and one-click unpublish.
- **Global search, filters, CSV/JSON export, full ZIP backup (records + files) and safe import.**

---

## Architecture (and why)

| Piece | Choice | Why |
|---|---|---|
| Frontend | Plain HTML, CSS, ES modules (no build step) | Easy to host and maintain; works on GitHub Pages |
| Database, auth, files | **Supabase** (Postgres + Auth + Storage) | Real persistence across devices, email sign-in, and **Row Level Security enforced inside the database**, which a static host cannot provide |
| Hosting | GitHub Pages via GitHub Actions | Free, deploys on every push; the workflow injects the public Supabase settings |

The browser only ever holds the **public anon/publishable key**. Every request runs as the signed-in user,
and the database decides what comes back. There is no server-side secret anywhere in this project.

### Access model

| Who | Can access |
|---|---|
| **Owner** (exactly one account, listed in `workspace_owner`) | Everything |
| **Client** (an invited account) | Only published case-study versions that are in an **active** share addressed to their email (not revoked, not expired), plus public ones. Never internal records. |
| **Anyone** (not signed in) | Only rows in `published_case_studies` with `audience = 'public'`, and their copied images |
| Any other signed-in user | Same as anyone. No private data. |

- Internal tables are owner-only. The `anon` role has **no table privileges** on them at all.
- Publishing copies the ticked text into `published_case_studies` and copies the ticked screenshots into
  the `published-media` bucket. Unpublishing **deletes** both. Private originals stay in `private-files`
  (owner-only).
- Images are served through **short-lived signed URLs** (1 hour). Storage policies only issue them for
  files that belong to a case study the requester may read.
- A client share is **not** a secret link. The client signs in at `client.html` with their own account.
- There is **no public sign-up**. Accounts are created in the Supabase dashboard.

These rules are tested against the real migration in Postgres (`database/tests/rls.test.ts`).

### Local mode

If no Supabase settings are configured, the app runs in **local mode**: records and files live in this
browser's IndexedDB only. Local mode is clearly labelled, has no login and no access control, and data is
lost if the browser's site data is cleared. It exists so the app can be tried and tested without a
backend. Use a full backup (Settings & Backup) to move local records into Supabase later.

---

## Set up Supabase (about 15 minutes)

1. **Create a project** at <https://supabase.com> (free tier is fine).
2. **Run the migration.** Open SQL Editor, paste all of `database/migrations/001_init.sql`, and run it.
   It creates the tables, triggers, RLS policies, and the two private storage buckets.
3. **Disable public sign-ups.** Go to Authentication → Sign In / Providers → *Allow new users to sign up*
   → **off**. Keep the Email provider enabled.
4. **Create your account.** Go to Authentication → Users → *Add user* → *Create new user*, and enter your
   email and a strong password with *Auto Confirm* on.
5. **Make yourself the owner.** Edit the email in `database/setup/set_owner.sql` and run it in the SQL
   Editor. It should return your email.
6. **Set the redirect URLs** for magic links and password reset. In Authentication → URL Configuration,
   set *Site URL* to your site, e.g. `https://<user>.github.io/hager-case-study-library/login.html`, and
   add the same URL (and `http://localhost:8000/login.html` for local use) under *Redirect URLs*.
7. **Get the public settings.** Project Settings → API gives you the **Project URL** and the
   **anon / publishable** key.
   **Never** use the `service_role` / secret key. `scripts/write_config.py` refuses it.

### Connect the deployed site

GitHub repository → Settings → Secrets and variables → Actions → **Variables** tab:

- `SUPABASE_URL` = your Project URL
- `SUPABASE_ANON_KEY` = the anon / publishable key

These are Actions **variables**, not secrets, because both values are public by design. Then re-run the
workflow (Actions → *Test and deploy* → *Run workflow*) or push any commit.

### Connect locally

```bash
cp .env.example .env          # fill in the two values
python scripts/write_config.py
python -m http.server 8000    # then open http://localhost:8000/login.html
```

`assets/js/config.js` then contains only the two public values. Run `python scripts/write_config.py`
with an empty `.env` to switch back to local mode before committing, if you prefer to keep it empty.

### Invite a client

1. Supabase → Authentication → Users → **Invite user** with the client's email.
2. In the app: open the experiment → *Prepare client version* (or reuse the public version) → tick what
   to show → *Approve for sharing*.
3. **Client Shares** → *New client share* → enter the same email, an optional expiry date, and tick the
   case studies.
4. Send them the client portal address (`…/client.html`). Revoke or expire a share at any time.

---

## Using it

- **Dashboard**: every number is computed from saved records. The filters narrow all cards.
- **Experiments**: every field is optional except the industry. Save with the button or **Ctrl/⌘+S**.
  Autosave runs 20 seconds after you stop typing on saved records. Unsaved edits are also kept in this
  browser and offered back if a tab crashes. The app warns before you leave with unsaved changes. If the
  same record was saved from another tab or device, you choose which version wins; the overwritten one
  stays in **Version history**.
- **Metrics**: pick only relevant metrics, or add custom ones with a unit, direction and definition.
  Missing values are never estimated. No % change is shown when the baseline is zero or missing. Totals
  over periods of different length also get per-day figures.
- **Evidence**: drop, click, or paste screenshots. Each has a caption, date, notes, a metric/observation
  and, for "after" evidence, a link to a change log entry. Click any image for the full-size viewer
  (← → Esc).
- **Visibility**: setting an experiment to *Public* or *Client-only* only labels it. Nothing is exposed
  until you prepare a version and publish it.

## Backups

- **Settings & Backup → Download full backup (.zip)** contains `backup.json` (every record, including
  attachment metadata and storage paths) plus every uploaded file under `files/private-files/…`. Keep
  copies in two places, weekly and before big changes.
- Supabase's own database backups (paid plans) **do not include Storage files**, so keep the ZIP backups.
- **Import** validates the file, shows exactly what will be added, **skips records whose ID already
  exists**, and never overwrites or deletes anything. Imported case studies arrive as drafts, so nothing
  becomes public until you publish again.
- Published images are copies and are not in the backup; they are recreated when you publish.

## Tests

```bash
# core logic: metric math, publishing snapshot, sensitive scan, backup validation, zip
deno test --allow-read --allow-net=jsr.io tests/unit.test.js
# database access control: the real migration in Postgres (PGlite) with Supabase auth/storage stand-ins
deno test --allow-read --allow-env --allow-net=registry.npmjs.org,jsr.io database/tests/rls.test.ts
# full browser workflow in Chrome (local mode)
pip install playwright && python tests/e2e/e2e_local.py
```

GitHub Actions runs the unit and database tests before every deployment.

## Project structure

```
index.html            owner workspace           assets/js/app.js
login.html            sign-in (no sign-up)      assets/js/login.js
client.html           client portal             assets/js/client.js
public-library.html   public case studies       assets/js/public.js
assets/css/styles.css one design system (screen + print)
assets/js/core/       data layer: adapters (Supabase / local), store, schema, metrics, publishing, backup
assets/js/ui/         DOM helpers, forms, galleries, metrics UI, case-study renderer
assets/js/views/      one module per page
database/migrations/  schema + RLS + storage policies
database/setup/       one-time owner assignment
database/tests/       access-control tests
scripts/              config generator (refuses secret keys)
tests/                unit + end-to-end tests
```

## Security notes

- Never commit `.env`, backups, or exported data. `.gitignore` covers the usual names.
- Pages ship a Content-Security-Policy that only allows scripts from this site and the pinned Supabase
  library on jsDelivr, and connections only to `*.supabase.co`. If you use a custom Supabase domain, add
  it to the CSP `<meta>` tag in the four HTML files.
- The sensitive-content check on publish is a heuristic (emails, IDs, phone numbers, money, links,
  project names). It cannot read images, so review every screenshot yourself.
