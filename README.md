# openVitae

A self-hosted health and fitness tracker for people who train across disciplines: running, strength, martial arts and mobility, with body composition and recovery data alongside. It runs as a single Docker container on a home server or NAS and is used through an installable web app.

> **Status:** early development. Not ready for general use yet.

- [User guide](docs/guide/README.md): using openVitae day to day, with screenshots
- [Deploying](docs/DEPLOYMENT.md): on a Synology NAS or any Docker host
- [Versions and upgrades](docs/VERSIONING.md) and the [changelog](CHANGELOG.md)
- [Roadmap](docs/ROADMAP.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Contributing](CONTRIBUTING.md) and [reporting a security problem](SECURITY.md)

## Installing

openVitae runs on your own server, and your phone uses it as an app. Three steps:

1. **Run the container.** On any machine with Docker and the Compose plugin, put [`docker-compose.yml`](docker-compose.yml) in a folder, set `TZ`, `PUID` and `PGID` in it, and start it with `docker compose up -d`. Your data lives in `./data` next to it. [Deploying](docs/DEPLOYMENT.md) walks through a Synology NAS step by step, and other Docker hosts.
2. **Give it an HTTPS address.** Put a reverse proxy with a certificate in front of it, such as Caddy, nginx or DSM's own, at an address like `https://fitness.example.com`. Phones only install web apps from HTTPS addresses. [On other Docker hosts](docs/DEPLOYMENT.md#on-other-docker-hosts) has a two-line Caddy setup.
3. **Open the address and create your account.** The first visit sets up the first account; after that, the owner can invite others from Settings → People.

### The app on your phone

- **iPhone or iPad:** open the address in Safari, tap **Share**, then **Add to Home Screen**.
- **Android, including GrapheneOS:** open the address in the browser, open its menu (⋮), then **Install app** or **Add to Home screen**.

It then opens full screen from its icon, like any other app, and keeps working without a connection: a workout, a weigh-in or a food you've had before is kept on the phone and sent once the server can be reached. On a computer, Chrome and Edge offer **Install** in the address bar too. More in the [user guide](docs/guide/getting-started.md#the-app-on-your-phone).

To update, pull the new image and restart the container (`docker compose pull && docker compose up -d`); the installed app picks up the new version the next time it's opened. See [Updating](docs/DEPLOYMENT.md#updating).

## Bringing in your data

**Settings → Your data → Import…** takes an openVitae export (.zip or one of its CSV files) or a training spreadsheet (.xlsx). A spreadsheet is read by sheet: Runs, Exercise, Body, Heart, Plan, Nutrition and Notes, with columns found by their headers. You see a preview of what would be added, with notes on what was guessed (such as activity types from names), before anything is saved. Weights typed in pounds (`=160.5/2.2`) are converted exactly, "NA" and "Not measured" become empty, and importing the same file again changes nothing.

From the command line, `uv run openvitae convert-workbook Training.xlsx` writes the same import as a .zip you can inspect first.

**Settings → Your data → From another app…** takes weigh-ins and other readings, or activities, from any app's CSV file or spreadsheet: pick which column is the date and which hold what (body weight in kg or lb, body fat, waist, resting heart rate, HRV, steps, sleep; or an activity's type, duration, distance, heart rate…), starting from a guess made from the column names, check, then import. Activities you have already are left out.

**Activities → Import** takes recordings from a watch, phone or another app: FIT, GPX and TCX files, or .zip and .gz files of them. Each becomes an activity with its laps and second-by-second samples, or fills in the measurements of a session you already logged by hand (your notes, effort and gear stay). The original files are kept on the server. For a large batch, such as a whole-account export, put it in the `import` folder in the data folder instead; it's imported in the background (see [Deploying](docs/DEPLOYMENT.md#8-recordings-from-a-watch-or-app-optional)).

Assistants that speak MCP, such as Claude, can read your data at `/mcp` with a personal access token (Settings → Sign-in and security); see [Deploying](docs/DEPLOYMENT.md#7-scripts-and-phone-shortcuts-optional).

**Settings → Garmin Connect** links your watch's account: new activities and daily numbers (resting heart rate, HRV, sleep, steps and more) then arrive by themselves, and history can be fetched back to a day you pick. See [Deploying](docs/DEPLOYMENT.md#9-garmin-connect-optional) for how it signs in.

The same page sets up notifications: a summary of each week and the alerts you choose (worn-out shoes, a missed weigh-in, a jump in training load), from the app itself on your phone or computer, through ntfy, or, with Apprise, Telegram, Signal, email and many other services.

**More → Food** logs what you eat by meal, from your own foods and recipes (or a quick entry), against daily calorie and macro targets; protein shakes logged as supplements count too. New foods can come from a barcode, looked up in Open Food Facts, or from a search of USDA FoodData Central. Its energy balance compares what you eat with what your watch says you burn and with your weight trend, and estimates what you actually burn.

## The coach

**More → Coach** answers questions about your training and health by looking things up in your log, with a language model you choose in Settings: one on your own network through an OpenAI-compatible server such as Ollama, a hosted service, or Anthropic's API. It can also read a note ("bench 3x8 @ 135, 20 min easy bike") into records to log, read a photo of a nutrition or supplement label into a new food or supplement, estimate a meal from a photo, draft the next weeks of your plan, and review each week; nothing it reads or drafts is saved until you confirm it. Nothing is sent anywhere until you set it up, you choose which kinds of data it may look at (always, never, or ask each time), and each answer shows exactly what it looked up. See [Deploying](docs/DEPLOYMENT.md#10-coach-optional).

## Development

You need [uv](https://docs.astral.sh/uv/), Node.js 22.22+ with pnpm, and optionally Docker.

```sh
# Terminal 1: API server on http://127.0.0.1:8000 (data is stored in backend/data/)
cd backend
cp .env.example .env
uv sync
uv run openvitae serve

# Terminal 2: web app on http://localhost:5173 (forwards /api to the server)
cd frontend
pnpm install
pnpm dev
```

| Task | Command |
|---|---|
| Backend tests and lint | `cd backend && uv run pytest && uv run ruff check . && uv run ruff format --check .` |
| Frontend lint, tests, type check and build | `cd frontend && pnpm lint && pnpm test && pnpm build` |
| End-to-end tests (see below) | `cd frontend && pnpm e2e` |
| Regenerate API types after changing the API | `scripts/gen-api.sh` |
| Create a migration after changing models | `cd backend && uv run openvitae makemigrations -m "describe the change"` |
| Made-up data to try it out (a new server only; `--zip` writes an import file instead) | `cd backend && uv run openvitae demo` |
| Remake the user guide's screenshots | `cd frontend && DOCS_SCREENSHOTS=1 pnpm e2e --project=chromium e2e/docs-screenshots.spec.ts` |
| Build the Docker image | `docker build -t openvitae:dev .` |

Never commit personal data such as spreadsheets, exports or notes. The `.gitignore` blocks common cases. How to make a change, the rules for database changes, and how releases are made are in [CONTRIBUTING](CONTRIBUTING.md).

### End-to-end tests

The Playwright tests in `frontend/e2e` click through the main flows in phone-sized Chromium and WebKit (the engine behind Safari on iPhones): sign-in with two-factor, activities and gear, body measurements, workouts, supplements, and export and import. They use the built web app and the real server, started with uv as in development, and each test starts its own server with an empty database.

```sh
cd frontend
pnpm exec playwright install chromium webkit    # once, and again after upgrading Playwright
pnpm e2e                                        # builds the web app first if the source changed
pnpm e2e --project=chromium e2e/body.spec.ts    # one browser, one file
pnpm exec playwright show-report                # the last run's report, with traces of failures
```

On Linux the browsers need some system libraries: `sudo pnpm exec playwright install-deps chromium webkit`. Without them, run Chromium only with `pnpm e2e --project=chromium`; CI runs both.

## Disclaimer

openVitae is not a medical device and does not give medical advice. It comes with no warranty, and you use it at your own risk. Each account agrees to the [disclaimer and terms of use](docs/DISCLAIMER.md) once, when it's made, or at its next visit for accounts made earlier. They're in the app under Settings → About too.

## Licence

openVitae is free software under the [GNU Affero General Public License](LICENSE), version 3 or (at your option) any later version: you may use, study, share and change it. If you share a changed version, or run one for other people over a network, you must offer them its source code under the same terms. The app links to its source under Settings → About; a changed version run for others should link to its own (the address is in `frontend/src/components/settings/AboutCard.tsx`).

Two additions, in [NOTICE](NOTICE):

- openVitae may be combined with Garmin's FIT SDK, which reads FIT files and has a licence of its own.
- The licence doesn't cover the openVitae name or logo: give a changed version a name of its own, so nobody mistakes it for this project.
