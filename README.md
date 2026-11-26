<div align="center">

# jobscout

**From hiring post to recruiter inbox, without the copy-pasting.**

jobscout finds fresh hiring posts on LinkedIn and public Telegram job channels, keeps only the ones that
include a recruiter's email or phone number, and helps you send a short, honest, personalised email to each
recruiter from your own Gmail.

![Python](https://img.shields.io/badge/Python-3.11%2B-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16%2B-4169E1?logo=postgresql&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright-2EAD33?logo=playwright&logoColor=white)
![License](https://img.shields.io/badge/license-proprietary-555555)

</div>

![Scrape page: live search of Telegram job channels](docs/screenshots/scrape.png)

## Why

Job seekers lose hours scrolling hiring posts, copying addresses and writing the same email over and over. Most
job portals hide recruiter contacts; social posts and community channels don't, but they're noisy. jobscout turns
that stream into a clean, de-duplicated list of recruiter contacts, then drafts an email for each one from your
real resume, never inventing experience.

## Features

**Find leads**
- **LinkedIn hiring posts** by role hashtag, with `#hiring` always required. Searches are combined and split
  automatically to stay within LinkedIn's query limits, with date filters from "last 24 hours" to custom ranges.
- **Public Telegram job channels** through their web preview: no Telegram account or API key. Each channel shows
  its measured contact rate; filter by keywords, date and experience range.
- **Only actionable posts are kept:** a post must contain an email, phone number or named contact. The same job
  posted in several places is saved once, channel promo addresses are ignored, and fee-asking scam posts are
  skipped.
- **Live feed:** every checked post streams in as it's processed, with the reason it was saved or skipped.

**Reach out**
- **Personal drafts from your resume:** the AI reads your uploaded resume and notes, works out your real
  experience, and writes a 110–170 word email per recruiter. If a role asks for more years than you have, it says
  so honestly and offers a more junior fit.
- **Send from your own Gmail** with an App Password: spaced 30–90 s apart, a per-user daily cap, retries for
  temporary errors, and status tracking (`drafted → sent / failed / replied / bounced`).
- **Multiple AI providers** via LangChain (Gemini, OpenAI, Anthropic, Groq, Ollama), falling back down the list
  when one hits its quota, with a plain template as the last resort.

**Manage**
- Contacts and posts tables with search and **CSV export**, plus search history.
- **Multi-user** with per-user data isolation, and free / paid plans enforced on the server.

| Contacts | Email drafts |
|---|---|
| ![Contacts](docs/screenshots/contacts.png) | ![Emails](docs/screenshots/emails.png) |

## Architecture

```mermaid
flowchart LR
    B[Browser] -->|HTTPS, session cookie| N["Next.js 16<br/>UI + route handlers<br/>(src/app/api/**)"]
    N -->|"X-Internal-Key<br/>(private network)"| A["FastAPI<br/>jobscout API"]
    A --> P[(PostgreSQL)]
    A --> J["Background jobs<br/>(live events over SSE)"]
    J --> L["LinkedIn scraper<br/>Playwright, persistent profiles"]
    J --> T["Telegram reader<br/>t.me/s public pages"]
    J --> M["Mailer<br/>Gmail SMTP"]
    J --> AI["LLM providers<br/>via LangChain"]
```

- **Backend-for-frontend:** the browser only talks to Next.js. Every backend endpoint has its own route handler,
  which checks the method and IDs, filters headers, blocks cross-site requests and attaches a server-only key.
  The Python API rejects anything without that key, so it is never exposed directly.
- **Jobs and live feed:** searches, logins, drafting and sending run as background jobs with an append-only
  event log, streamed to the UI with Server-Sent Events and resumable after a reload.
- **Pluggable sources:** each source is one scraper module plus a pipeline. LinkedIn and Telegram share contact
  extraction, de-duplication and the live-event format.

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 16 (App Router, route handlers), React 19, TypeScript, Tailwind CSS v4, IBM Plex |
| Backend | Python 3.11+, FastAPI, Uvicorn, SQLAlchemy 2, Alembic, Pydantic Settings, Typer CLI |
| Data | PostgreSQL (partial unique indexes keep each email and phone unique per user) |
| Scraping | Playwright (Chromium, persistent sessions), plain HTTP for Telegram previews |
| Extraction | Rule-based parsing, `phonenumbers` (E.164), optional LLM analysis |
| AI | LangChain `init_chat_model` across Gemini / OpenAI / Anthropic / Groq / Ollama |
| Email | `smtplib` with STARTTLS → SSL fallback, resume attachments (PDF/DOCX text extraction) |
| Security | scrypt password hashing, hashed session tokens, Fernet-encrypted credentials, rate limiting |

## Getting started

### Prerequisites

| Tool | Version | Check with |
|---|---|---|
| Git | any | `git --version` |
| Python | **3.11 or newer** (tested up to 3.14) | `python --version` |
| Node.js | **20.9 or newer** (required by Next.js 16) | `node --version` |
| PostgreSQL | **14 or newer**, installed and running | your OS service list, or `pg_isready` |

You also need the password of a PostgreSQL user that may create databases. The `postgres` user you chose
while installing PostgreSQL works.

Only for email outreach (you can add these later): a Gmail account with 2-Step Verification and an
[App Password](https://myaccount.google.com/apppasswords), plus a key for at least one AI provider, for example a
free [Gemini key](https://aistudio.google.com/apikey). Without an AI key, emails are written from a plain template.

The app runs as **two processes in two terminals**: the Python API (port 8000) and the Next.js web app
(port 3000). Both must be running while you use it.

### 1. Clone

```bash
git clone <this-repo-url> jobscout
cd jobscout
```

### 2. Install the backend (terminal 1)

**Windows (PowerShell)**

```powershell
cd backend
python -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install -e ".[dev]"
playwright install chromium
copy .env.example .env
```

If PowerShell says *running scripts is disabled on this system*, run
`Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once, then activate again.

**macOS / Linux**

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -e ".[dev]"
playwright install chromium        # Linux: playwright install --with-deps chromium
cp .env.example .env
```

Your prompt now starts with `(.venv)`. Every `jobscout` command below needs that, so activate the virtual
environment again in each new terminal.

### 3. Fill in `backend/.env`

Open `backend/.env` in an editor. Three values are required; everything else can stay as it is.

1. **`DATABASE_URL`**: replace `your_password` with your PostgreSQL password (and `postgres` with your user name
   if it differs). The database itself does not have to exist yet. If the password contains special characters,
   URL-encode them (`@` → `%40`, `#` → `%23`, `/` → `%2F`, `:` → `%3A`).
   ```
   DATABASE_URL=postgresql+psycopg://postgres:MyPassword@localhost:5432/jobscout
   ```
2. **`FERNET_KEY`**: run `jobscout keygen`. It prints a complete `FERNET_KEY=...` line: replace the empty
   `FERNET_KEY=` line with it. Keep this key: if it changes later, saved LinkedIn and Gmail passwords can no
   longer be decrypted and must be entered again.
3. **`INTERNAL_API_KEY`**: generate a random secret and paste it after `INTERNAL_API_KEY=`. Copy it somewhere,
   since the frontend needs the same value in step 5.
   ```bash
   python -c "import secrets; print(secrets.token_urlsafe(48))"
   ```

Optional: `DEFAULT_PHONE_REGION` (country for phone numbers written without `+code`, default `IN`) and the AI keys
(`GEMINI_API_KEY`, ...). See [Configuration](#configuration).

### 4. Create the database and start the API

```bash
jobscout db create
jobscout serve
```

`db create` creates the database named in `DATABASE_URL` and runs every migration; it ends with
*Tables are up to date*. It is safe to run again. `serve` prints `API on http://127.0.0.1:8000`.
**Leave this terminal open.**

### 5. Install and start the frontend (terminal 2)

Open a second terminal in the project folder.

**Windows (PowerShell)**

```powershell
cd frontend
npm install
copy .env.example .env.local
```

**macOS / Linux**

```bash
cd frontend
npm install
cp .env.example .env.local
```

Open `frontend/.env.local` and set `INTERNAL_API_KEY` to **exactly the same value** as in `backend/.env`. Leave
`BACKEND_URL=http://127.0.0.1:8000` unless you changed the API port. Then start it:

```bash
npm run dev
```

Open **http://localhost:3000**. Leave this terminal open too.

### 6. First run

1. Click **Create an account** (password: 8+ characters). **Home** then shows a setup checklist with the next step.
2. **Find leads → Telegram** works immediately: a few public job channels are added for you, and no Telegram
   account or API key is needed.
3. **LinkedIn**: in **Settings → LinkedIn accounts**, add your login. A Chrome window opens on the computer running
   the API; finish any OTP / CAPTCHA there.
4. **Emails** is a paid-plan feature. To unlock it for your own account, run this in the backend terminal
   (stop `serve` with `Ctrl + C` or use a third terminal with the venv activated):
   ```bash
   jobscout user set-plan you@example.com paid
   ```
   Then in **Settings**, connect your Gmail address with its App Password and upload your resume.

### Starting it again later

```bash
# terminal 1
cd backend
.venv\Scripts\Activate.ps1        # macOS/Linux: source .venv/bin/activate
jobscout serve

# terminal 2
cd frontend
npm run dev
```

After `git pull`, also run `python -m pip install -e ".[dev]"` and `jobscout db upgrade` in `backend/`, and
`npm install` in `frontend/`. Restart a server after editing its `.env` file.

### Keeping the database small

On a small hosted plan (for example 1 GB), check usage and remove data jobscout doesn't need:

```bash
jobscout db size                      # space used, per table, against the plan (--limit-mb, default 1024)
jobscout db cleanup                   # shows what would go and asks before deleting
jobscout db cleanup --older-than 180  # also posts saved more than 180 days ago
```

Cleanup removes posts and contacts with no email or phone, searches that saved nothing, failed or dry-run
auto-apply rows and expired logins. Contacts you've emailed (or drafted an email for) and their posts are always kept.

### Setup troubleshooting

| Problem | Fix |
|---|---|
| `jobscout: command not found` / *not recognized* | The virtual environment isn't active in this terminal: activate it (step 2) |
| `FERNET_KEY is not set` | Run `jobscout keygen` and put the line into `backend/.env` (step 3) |
| `password authentication failed` | Wrong user or password in `DATABASE_URL`; URL-encode special characters |
| `connection refused` on port 5432 | PostgreSQL isn't running: start its service |
| `permission denied to create database` | Use a user that may create databases, or create the database yourself and run `jobscout db upgrade` |
| `Executable doesn't exist` (Playwright) | Run `playwright install chromium` with the venv active |
| UI says *Can't reach the backend* | `jobscout serve` isn't running, or `BACKEND_URL` points to the wrong port |
| Sign-up / every request fails with *Not found* | `INTERNAL_API_KEY` differs between `backend/.env` and `frontend/.env.local`; fix it and restart both |
| `address already in use` | An old server still holds port 8000 / 3000: stop it, or use `jobscout serve --port 8001` with a matching `BACKEND_URL` |
| *Email outreach is available on the paid plan* | Run `jobscout user set-plan you@example.com paid` |

See the **[user guide](docs/GUIDE.md)** for full usage, the CLI and more troubleshooting.

### Running on a server

`npm run dev` is for your own machine. For a shared deployment, run `npm run build` then `npm start` behind a
reverse proxy with HTTPS (the production build sends HSTS and upgrades requests to HTTPS, so plain http will not
work), set `COOKIE_SECURE=true` in `backend/.env`, and keep port 8000 private. LinkedIn logins open a visible
browser, so the server needs a desktop session for them.

## Configuration

Backend settings live in `backend/.env` (template: [`backend/.env.example`](backend/.env.example)).

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | **Required.** PostgreSQL connection string |
| `FERNET_KEY` | **Required.** Encrypts stored LinkedIn and Gmail passwords (`jobscout keygen`) |
| `INTERNAL_API_KEY` | **Required.** Shared secret between Next.js and the API; must match `frontend/.env.local` |
| `COOKIE_SECURE` | `true` in production (HTTPS only) |
| `MAX_BROWSER_JOBS` | Browser-based jobs allowed at once across all users (default 2) |
| `GEMINI_API_KEY`, `LLM_MODELS`, `*_API_KEY` | AI providers for writing emails, in fallback order |
| `DAILY_EMAIL_CAP`, `EMAIL_MIN_DELAY`, `EMAIL_MAX_DELAY` | Default sending limits and spacing |
| `DEFAULT_PHONE_REGION` | Country for phone numbers written without a country code (e.g. `IN`) |
| `HEADLESS` | Run the LinkedIn browser hidden (`false` recommended) |

Frontend settings live in `frontend/.env.local` (template: [`frontend/.env.example`](frontend/.env.example)):
`BACKEND_URL` and `INTERNAL_API_KEY`. Both are server-only and never sent to the browser.

## Project structure

```
.
├── backend/
│   ├── src/jobscout/
│   │   ├── web/            FastAPI app, auth, email + Telegram APIs, background jobs
│   │   ├── scrapers/       linkedin.py (Playwright), telegram.py (public web preview)
│   │   ├── pipeline/       per-source search loops: filter, extract, save
│   │   ├── extract/        contacts, rules, dates, AI post analysis
│   │   ├── mailer/         drafting, Gmail SMTP sender, resume parsing, send worker
│   │   ├── security/       users and sessions, encryption, rate limiting
│   │   ├── db/             SQLAlchemy models, repository helpers
│   │   ├── migrations/     Alembic migrations
│   │   ├── llm.py          multi-provider LLM client with quota-aware fallback
│   │   └── cli.py          `jobscout` command-line interface
│   └── tests/              pytest suite (unit, API and database tests)
├── frontend/
│   └── src/
│       ├── app/            pages and one route handler per API endpoint (app/api/**)
│       ├── components/     app shell, scrape, email and auth UI, design-system primitives
│       └── lib/            API client, SSE job stream, server-side backend gateway
└── docs/                   user guide and screenshots
```

## Security

- **Private API:** the backend accepts only requests from the Next.js server (shared key, constant-time compared).
  Its OpenAPI docs are disabled.
- **Route allow-list:** explicit route handlers, ID validation, header allow-listing, request size limits and
  CSRF protection (Origin / Sec-Fetch-Site).
- **Accounts:** scrypt password hashing, random session tokens stored as SHA-256 hashes, httpOnly SameSite
  cookies, and login / sign-up rate limiting.
- **Secrets at rest:** LinkedIn passwords and Gmail App Passwords are encrypted with Fernet and never returned
  to the browser.
- **Headers:** Content Security Policy, `frame-ancestors 'none'`, `nosniff`, Referrer-Policy and
  Permissions-Policy on every page, plus HSTS in production.
- **Isolation:** every query is scoped to the signed-in user, and server-side plan checks (RBAC) gate paid
  features.

Please report vulnerabilities privately; see [SECURITY.md](SECURITY.md).

## Testing

Unit tests need nothing but the activated virtual environment:

```bash
cd backend
pytest                    # database tests are skipped
```

The full suite also needs a **separate, empty** test database: it is wiped on every run, so never point it at
your real one (the tests refuse a database named `jobscout`). Create it once with your own credentials, then run:

```powershell
# Windows (PowerShell)
$env:DATABASE_URL = "postgresql+psycopg://postgres:MyPassword@localhost:5432/jobscout_test"
jobscout db create
$env:TEST_DATABASE_URL = $env:DATABASE_URL; Remove-Item Env:DATABASE_URL
pytest
```

```bash
# macOS / Linux
export TEST_DATABASE_URL=postgresql+psycopg://postgres:MyPassword@localhost:5432/jobscout_test
DATABASE_URL=$TEST_DATABASE_URL jobscout db create
pytest
```

Frontend checks:

```bash
cd frontend
npm run lint && npm run typecheck
```

The backend suite covers extraction rules, date filters, LinkedIn query building, the Telegram reader and
filters, per-user isolation, plan enforcement, rate limits, the email worker (against a local SMTP server) and
LLM quota fallback. CI runs it on every push (see `.github/workflows/ci.yml`).

## Responsible use

- **Respect each platform's terms.** LinkedIn's Terms of Service prohibit automated scraping, and accounts used
  for it can be restricted. Keep volumes low, use the visible browser, and prefer a secondary account. Telegram
  support reads only public channel pages, at a polite rate.
- **Contact data is personal data.** Store only what recruiters publish so candidates can apply, honour removal
  requests, and comply with applicable law (for example India's DPDP Act, GDPR and CAN-SPAM).
- **Send fewer, better emails.** Every email includes an opt-out line, sending is capped per day, and drafts are
  meant to be reviewed before they go out.

## License

Copyright © 2026 Pranav Lande. All rights reserved.

This repository is published for viewing and evaluation only. No permission is granted to use, copy, modify or
distribute the software without prior written consent. See [LICENSE](LICENSE).
