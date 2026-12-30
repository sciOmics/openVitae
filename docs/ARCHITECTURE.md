# Architecture

> **Status:** design draft. openVitae is in early development. This document describes the target design; the [roadmap](ROADMAP.md) says which phase builds each part.

## 1. Goals and principles

openVitae is a self-hosted health and fitness log for people who train across disciplines (running, lifting, martial arts, mobility) and also track body composition and recovery. It runs as a single Docker container on a home server or NAS and is used through an installable web app on phone and desktop.

1. **Data stays on your server.** No telemetry. The server only contacts services the user configures: Garmin Connect, a weather service, an LLM provider, a notification server or the push services of the user's browsers.
2. **API-first.** The web app uses the same REST API that scripts, phone shortcuts, the MCP server and any future native app use.
3. **Store facts; derive everything else.** Pace, rolling totals, BMI, gear mileage, estimated one-rep max and trend lines are calculated from raw records, never typed in or stored as hand-maintained values.
4. **Never retype what a device recorded.** Watch data arrives through connectors. Manual entry is for what devices can't know: sets and loads, effort, pain, notes.
5. **Integrations are optional and fail independently.** If a connector breaks, logging, history and charts keep working.
6. **Low-maintenance deployment.** One container, one data directory, SQLite, automatic migrations and backups.

## 2. System overview

```mermaid
flowchart LR
  subgraph clients[Clients]
    pwa["Web app (PWA)<br/>phone and desktop"]
    mcpc["MCP clients<br/>(LLM assistants)"]
    scripts["Scripts and shortcuts"]
  end
  proxy["Reverse proxy<br/>(HTTPS)"]
  subgraph container[openvitae container]
    api["FastAPI<br/>REST API + web app"]
    mcp["MCP endpoint"]
    jobs["Scheduler<br/>sync, enrichment, backups"]
    conn["Connectors<br/>Garmin, FIT import"]
  end
  subgraph data["/data volume"]
    db[("SQLite")]
    files["FIT/GPX archive"]
    backups["Backups"]
  end
  garmin["Garmin Connect"]
  weather["Open-Meteo"]
  llm["LLM provider<br/>(local or cloud)"]
  notify["ntfy, Apprise or<br/>browsers' push services"]

  pwa --> proxy
  mcpc --> proxy
  scripts --> proxy
  proxy --> api
  proxy --> mcp
  api --- db
  mcp --- db
  jobs --> conn
  conn --> garmin
  conn --> files
  conn --> db
  jobs --> weather
  jobs --> backups
  api --> llm
  jobs --> notify
```

The container runs one process: a FastAPI application that serves the API, the built web app and the MCP endpoint, and runs background jobs on an in-process scheduler. A single process keeps SQLite writes simple and guarantees scheduled jobs never run twice.

## 3. Technology choices

| Concern | Choice | Notes |
|---|---|---|
| Backend language | Python 3.13 | |
| Web framework | FastAPI + Uvicorn | OpenAPI schema generated from Pydantic models |
| ORM and migrations | SQLAlchemy 2 + Alembic | Migrations run automatically at startup, after a backup |
| Database | SQLite (WAL mode) | One file under `/data`; schema kept Postgres-compatible. One write at a time: a request waits up to 5 s for another to finish, background jobs up to a minute |
| Background jobs | APScheduler (in-process) | Single worker process, so jobs never run twice |
| FIT decoding | `garmin-fit-sdk` | Garmin's official Python SDK |
| Garmin Connect | `garminconnect` | Unofficial; version pinned (see §8.2) |
| Password hashing | argon2id (`argon2-cffi`) | |
| Frontend | React + TypeScript, Vite | Single-page app served by FastAPI |
| UI components | Mantine | Forms, date pickers, dark mode and mobile layouts built in |
| Data fetching | TanStack Query + `openapi-fetch` | TypeScript types generated from the backend's OpenAPI schema |
| Charts | Apache ECharts | Zoom/pan, dual axes, large time series |
| Maps | Leaflet | Tile server configurable |
| PWA | `vite-plugin-pwa` (Workbox) | Installable; offline app shell and in-progress workouts |
| Packaging | Docker, multi-arch (amd64, arm64), GHCR | |
| Tooling | uv, Ruff, pytest; pnpm, ESLint, Vitest | |

- **Why Python:** it has the best libraries for FIT and Garmin data, numerical analysis and LLM SDKs, and it is the maintainer's primary language.
- **Why not a Python-only UI framework** (Streamlit, Dash, NiceGUI): they need a live server round-trip for every interaction. That makes logging sets on a phone with poor reception unreliable and rules out offline use.
- **Why generated API types:** the Pydantic schemas are the single source of truth. If the backend changes a field, the frontend fails to type-check instead of failing at runtime.

## 4. Repository layout

```
backend/                  Python package (uv project)
  src/openvitae/
    api/                  HTTP routes, one module per area
    models/               SQLAlchemy models
    migrations/           Alembic migrations, applied at startup
    schemas/              Pydantic request/response models        (Phase 1)
    services/             Domain logic: metrics, matching, imports (Phase 1)
    connectors/           Garmin Connect, FIT import               (Phase 2)
    llm/                  Tool layer, MCP server, providers        (Phase 4)
  tests/
frontend/                 React + TypeScript web app (Vite)
  src/api/                Generated OpenAPI types and client
  src/pages/, src/components/
docker/                   Container entrypoint
docs/                     Architecture, roadmap, deployment
scripts/                  Developer scripts (e.g. API type generation)
Dockerfile, docker-compose.yml
```

## 5. Conventions

### Units
- Stored in SI units: kg, m, s, °C, bpm, ms (HRV). Display units are per-user preferences (km/mi, kg/lb, °C/°F).
- Input accepts natural forms: `52:17`, `4:05:30`, `160.5 lb`, `73 kg`, and `159.4 21.3%` (weight and body fat in one line).
- Strength loads store kg for analysis **and** the unit as entered, so a 45 lb dumbbell displays as 45 lb, not 20.41 kg. Conversions use the exact factor 1 lb = 0.45359237 kg.

### Time
- Timestamps are stored in UTC together with the IANA timezone where the event happened. A `local_date` is stored for day-based queries, so an evening run while traveling belongs to the local day.
- Day-level records (daily wellness) are keyed by local date.
- The first day of the week is a user preference.

### Identifiers and provenance
- Primary keys are UUIDv7: time-ordered, and creatable by clients while offline, which makes retried requests idempotent.
- Records carry a `source` (manual, import, fit_upload, garmin, …) and an `external_id`. The combination (user, source, external id) is unique, so re-running an import or sync never duplicates data.
- Every table carries a `user_id` (child tables, such as sets, through their parent), and every request reads and writes only the signed-in person's rows: by id through `get_owned`, references in bodies through the same check, lists filtered by user. `tests/test_isolation.py` holds that to account: with two accounts, it tries every endpoint that takes an id with each of the first account's records as the second, reads every list, and checks that nothing of the first comes back or changes.
- More than one person: the owner (made at setup) invites others with single-use links (`account_links`, only a hash of the token kept; the token goes after a `#`, so it stays out of access logs), makes password-reset links, turns accounts off (signed out, tokens refused, background jobs skip them, push devices dropped) and deletes them with their files. An import that names another account's ids gets ids of its own (uuid5 of the account and the original id), so imports neither fail on nor reveal the other's records.

### Derived values
Computed on read (and cached if needed), never stored by hand: pace and speed; calendar-based rolling and weekly totals; BMI; trend lines; gear distance; estimated 1RM and training volume; plan adherence; training load; personal records.

## 6. Data model

Core entities and relationships:

```mermaid
erDiagram
  USER ||--o{ ACTIVITY : logs
  USER ||--o{ MEASUREMENT : records
  ACTIVITY }o--|| ACTIVITY_TYPE : "is a"
  ACTIVITY }o--o| GEAR : uses
  ACTIVITY ||--o{ STRENGTH_SET : contains
  STRENGTH_SET }o--|| EXERCISE : of
  TEMPLATE ||--o{ TEMPLATE_ITEM : lists
  TEMPLATE_ITEM }o--|| EXERCISE : of
  ACTIVITY }o--o| TEMPLATE : "started from"
  PLAN ||--o{ PLANNED_WORKOUT : schedules
  PLANNED_WORKOUT |o--o| ACTIVITY : "fulfilled by"
  MEASUREMENT }o--|| METRIC : "value of"
  GOAL }o--o| METRIC : targets
  RACE |o--o| ACTIVITY : "result of"
  ACTIVITY ||--o{ FUEL_INTAKE : "fuelled by"
  FUEL_INTAKE }o--|| FUEL_PRODUCT : of
  SYMPTOM }o--o| ACTIVITY : "linked to"
```

### 6.1 Activities

One table holds every session of every type.

| Group | Fields |
|---|---|
| Core | type, title, start time (UTC) and timezone, local date, elapsed and moving time, effort (RPE 1–10), notes |
| Endurance | distance, elevation gain and loss, start altitude, average and max heart rate, recovery heart rate, cadence, calories, device training load and training effect |
| Context | temperature, humidity, conditions, start coordinates, place name, terrain (road, trail, mixed, track, treadmill), gear |
| Links | template (strength), planned workout, race, source file |
| Provenance | source, external id |
| Type-specific | a small JSON object for extras, e.g. rounds and round length (martial arts) or gi/no-gi |

Activity types are data, not code. Seeded types are run, trail run, walk, hike, bike, swim, strength, BJJ, Muay Thai, yoga, mobility, stair climber and other, and users can add their own. Each type declares a category (endurance, strength, martial arts, mobility, other) and whether distance applies.

Laps and second-by-second samples come from recordings (FIT, GPX and TCX files, §8.3). When samples are stored, the fastest time over each standard distance (400 m to the marathon) within the activity is worked out (`best_efforts`), so records and rankings never need every stream decoded again; separating a recording works them out again for both activities. Laps are rows (`activity_laps`). Samples are stored as one compressed record of columns per activity (`activity_streams`), not one row per sample: time from the start, position, altitude, distance, speed, heart rate, cadence (steps per minute), power and the device's temperature, rounded to what the sensors can resolve and zlib-compressed JSON. An hour at one sample per second is about 50 KB.

### 6.2 Strength training and routines

The model has to represent how people actually write workouts down. Examples it must handle:

| As written | Meaning | Represented as |
|---|---|---|
| Bench press 5 × 185 lb | reps × load | reps 5, load 185 lb |
| One-arm rows 10/side @ 50 lb | one side at a time | reps 10, side "each" |
| Front squats 12 with two 16 kg kettlebells | two implements, kg | load 16 kg, implements 2 |
| Lat pulldown 10 on pin 9 | machine stack position | level "#9" |
| Banded lateral walks | resistance band | level, e.g. "red band" (user-defined) |
| Dips 8, push-ups 20 | bodyweight reps | reps only |
| Plank 60 s; stretches 30 s each side | timed | duration |
| Suitcase carry 70 lb for 40 m | loaded carry | load plus distance or duration |
| Deadlift 5 × 225 → plank → deadlift 3 × 275 → plank | same exercise recurs, interleaved | ordered sets; exercises may repeat |
| Upper A and Upper B alternate weekly | template rotation | rotation group |

Entities:

- **Exercise:** name, aliases, category (push, pull, legs, core, mobility, rehab, carry, grip, …), equipment, primary and secondary muscles, load kind (external, bodyweight, bodyweight plus added load, assisted, level, none), default unit, unilateral flag, default implement count, optional mapping to Garmin's exercise names.
- **Template:** name, kind (strength or routine), optional rotation group, default number of rounds, and ordered **template items**. Each item has an exercise, an optional block label for supersets and circuits, target sets, reps or a rep range, per-side flag, load with unit and implement count, level, duration, distance, rest and notes. The same exercise can appear in several items with different targets.
- **Set (logged):** belongs to an activity, in the order performed. It records the exercise, block and round, set type (warm-up, working, drop, AMRAP, failure), side, reps, load (kg plus the unit as entered), implement count, level, duration, distance, optional RIR/RPE, completed flag and notes, plus a link to the template item it came from.
- **Routines:** stretching and mobility routines use the same template and set structures with durations and left/right items, plus a follow-along timer in the UI. A completed routine is logged as a mobility activity.

Behaviour:
- Starting a workout from a template pre-fills each set with what was actually done the last time that template item was performed, falling back to the template's targets.
- "Next up" for a rotation group is its least recently performed template.
- Derived values: total load = load × implements; volume = reps × total load (doubled for each-side sets); estimated 1RM (Epley) for weighted sets of up to 12 reps; best sets and personal records per exercise.

### 6.3 Measurements

One generic time series covers body, vitals, sleep, recovery and lab values.

- **Metric:** key, name, SI unit, category (body, cardio, sleep, recovery, lab, other), daily aggregation (last, mean, sum, min, max), whether higher or lower is better, display precision. Built-in metrics include body weight, body fat %, waist, resting heart rate, overnight HRV, sleep duration and score, Body Battery, stress, steps, VO2 max, training readiness and blood pressure. Users can add their own (e.g. ferritin).
- **Measurement:** metric, timestamp, local date, value, source, external id, note.

Any metric can be charted against time, or against another metric, without new code. Noisy metrics such as bioimpedance body fat and daily weight are shown with a time-weighted exponential trend, so irregular gaps between readings don't distort it. BMI is derived from weight and the height in the user's profile.

### 6.4 Plans, schedule, races, goals and milestones

- **Training plan:** name, optional goal race, notes; its date range is derived from its planned workouts. Deleting a plan deletes its planned workouts, never logged activities.
- **Planned workout:** date, time of day (morning, evening, any), activity type, optional template, targets (distance, duration, description), tags (e.g. recovery week, taper, hills, long run), status (planned, completed, missed, skipped), and the activity that fulfilled it. Status is derived, never stored: completed once an activity is linked (or it was marked done by hand), skipped when marked so, missed once its day has passed, otherwise planned. Activities are matched automatically by local date and type (any kind of run fulfils a planned run; a workout from a template prefers the plan for that template; the time of day breaks ties), an activity fulfils at most one planned workout, and links can be changed by hand. A link made by hand stays when the activity's day or kind changes, or its recording merges in; automatic links follow the day and kind. Activities brought in by an import are linked like logged ones, once all its files are in. Weekly totals, rolling volume and adherence are derived.
- **Weekly schedule:** the recurring pattern, e.g. "Tuesday morning: strength from the Upper rotation; Thursday evening: yoga". A slot has a weekday, time of day, activity type, and either a template or a rotation group, plus optional targets. Slots are never copied into the calendar: on any day without a planned workout of the same kind (whatever its status), the day's slots are shown as suggestions, and today's suggestion resolves a rotation group to its least recently done template. Skipping a scheduled workout once records a skipped planned workout for that day; an activity of the same kind logged outside the plan fulfils the slot.
- **Race:** name, date, distance, kind (road, trail, ultra), link, status (interested, registered, completed, did not start, did not finish), goal time, result, linked activity.
- **Goal:** a metric target (e.g. body fat at or below a value by a date), a performance target (e.g. 10 km under 55:00) or a completion target (e.g. finish an ultra). Progress is derived from measurements, best efforts and race results.
- **Milestone:** dated achievements and periods, such as martial-arts rank promotions or gym memberships. These feed stats such as training hours since the last promotion.

### 6.5 Gear

Shoes and other equipment: name, brand and model, start and retirement dates, starting distance (for gear bought used), retirement threshold (default 500 km for shoes), default activity types, aliases (for matching names during imports) and a link to the Garmin gear record. Distance is derived from linked activities. Two gear records can be merged when the same item was entered under different names.

### 6.6 Fuel library

Endurance nutrition products: category (gel, chew, bar, drink mix, real food), brand, product, flavor, carbs, sodium, caffeine, calories, rating, buy-again flag and notes. An optional per-activity fuel log (product, quantity, time) gives carbs and sodium per hour and feeds a race fueling planner.

### 6.7 Supplements

- **Supplement:** name (e.g. creatine monohydrate, protein shake), default dose and unit (g, mg, scoop, capsule, ml), schedule (daily, training days, as needed), optional protein and calories per dose, notes, archived flag.
- **Intake:** supplement, local date (and time if known), amount, note. The home screen checklist creates one with the default dose in a single tap. Adherence and streaks are derived; doses with nutrition values count toward daily food totals in Phase 5.

### 6.8 Symptoms

A structured pain and illness log: kind (pain, illness, fatigue, other), body part and side, severity 0–10, timing (during, after, next morning), optional linked activity and a note. This turns comments like "mild knee pain at 8 km" into data that can be charted against mileage, gear and terrain.

### 6.9 Files

Original FIT, GPX and TCX files from uploads, the import folder and connectors are stored byte for byte under `/data/files/<user id>/<year>/<sha256>.<kind>`, with a row in `activity_files` (original name, size, how it arrived). Keeping the originals means activities can be re-read when parsing improves, and the file can be downloaded again. A file is recognised as already imported by its SHA-256, or by its recording id when it's a different copy of the same recording (a FIT file's maker, serial number and creation time). Deleting an activity deletes its files.

Meal photos are kept under `/data/files/photos/<user id>/<year>/<id>.jpg`, with a row in `meal_photos` (day, meal, size). The app resizes a photo to 1600 pixels on its longer side and re-encodes it as a JPEG before sending it; the server doesn't decode images, but reads the JPEG's segments, refuses anything that isn't a JPEG of at most 3 MB and 4096 pixels a side, and drops every metadata segment (EXIF with location and camera, XMP, ICC, comments) before writing it. Photos are served only to their owner, and never sent to the coach.

### 6.10 Food (Phase 5)

Foods (from Open Food Facts, USDA FoodData Central or custom), recipes, meal entries with quantities, and calorie and macro targets. Energy balance combines intake, the watch's expenditure estimate and the weight trend.

So far: a **food** has its nutrition per serving (calories, protein, carbs, fat, fiber), what a serving is and, when known, its weight, an optional barcode and where it came from. A **food entry** is servings of a food on a day and meal (breakfast, lunch, dinner, snack), or a quick entry with numbers of its own; its numbers are copied in when logged, so editing or deleting the food later doesn't rewrite what was eaten, and changing an entry's servings scales them. Daily targets for calories, protein, carbs and fat live in the profile. Daily totals add the nutrition of supplements taken (per dose, in proportion to the amount), so protein shakes count.

A **recipe** is a food with ingredients and the number of servings it makes. An ingredient is servings of a food, with the numbers for that amount, or a name and numbers of its own. A serving's numbers are the ingredients' together divided by the servings made (an amount an ingredient doesn't have counts as none), kept on the recipe's food row, so a recipe is searched, offered again and logged like any food. When a food changes, the recipes with it in them are worked out again, however deep (a recipe can go in another, never in itself), inner ones first; deleting a food leaves its last numbers in the recipes it was in. A serving can't come to more than any food may have (10,000 kcal), so a change that would do that is refused.

Fuel taken during an activity (servings of a fuel-library product at a minute into it, or something else) keeps its amounts as logged, like food entries; the activity shows the totals with carbs and sodium an hour over its time, and the day's food totals include it.

A race can keep a fueling plan's settings (products from the fuel library in turn, carbs an hour, the first minute, a caffeine limit, an expected time); the app works out the schedule from them and the products as they are now: each next serving comes once the last one's carbs are "used" at the rate, products past the caffeine limit are passed over, and nothing is planned in the last ten minutes.

Energy balance puts each day's intake beside the watch's estimate of energy burned (Garmin's daily total, stored as the "energy_out" metric) and the smoothed weight trend, up to yesterday, since today isn't over. Its estimate of what's actually burned uses the last 28 days: the average intake over the days logged, minus the least-squares slope of the weigh-ins times 7,700 kcal per kilogram; it waits for 21 logged days and weigh-ins on 4 days, and says which is missing.

Camera scanning reads barcodes in the browser; nutrition and supplement labels, and meals, are read from a photo by the coach's model once it's set up. Either way the result is shown for confirmation before saving. The server's Permissions-Policy allows the camera for the app itself only (`camera=(self)`).

So far, barcodes: typed, or scanned with the camera. The browser's own barcode reader is used where it reads product barcodes (Chromium on Android with Google's services); everywhere else (Safari, and Android without Google's services) [ZXing](https://github.com/zxing-cpp/zxing-cpp) compiled to WebAssembly reads them, through the `barcode-detector` package. Its 1 MB `.wasm` is served by the app, not the package's default CDN, and is fetched the first time it's needed rather than kept in the offline cache; the CSP allows compiling WebAssembly (`'wasm-unsafe-eval'`), not JavaScript from strings. A barcode is matched against your own foods first; otherwise only the barcode is sent to Open Food Facts (its address is a setting, so tests point it at a closed port), and what comes back fills the new-food form, per serving when the product says what a serving is and per 100 g otherwise, to check before saving. A search can also go beyond your own foods to USDA FoodData Central's generic foods (only the search is sent; values per 100 g, energy from kilojoules when that's all there is). Foods record which of these they came from. Supplements can have a barcode too: scanning one from the home checklist logs its usual dose, and one that isn't yours yet is looked up the same way to fill in a new supplement, with a dose of one serving ("2 capsules", "5 g") and protein and calories per dose.

## 7. API

- JSON REST under `/api/v1`, documented by the generated OpenAPI schema at `/api/openapi.json`. Browsing it at `/api/docs` is off by default (`OPENVITAE_API_DOCS_ENABLED`): that page loads Swagger UI from a CDN, and on the app's own origin a compromised copy could read a signed-in browser's data.
- The web app authenticates with a session cookie. Scripts and MCP clients use personal access tokens (Bearer), which are scoped and revocable.
- Creates are idempotent. Clients may send the record's UUID, and repeating a request returns the existing record. This is what makes offline logging safe to retry.
- List endpoints are paginated by time with cursors.
- Insights (`/api/v1/insights/…`) are computed on request from the stored records, never stored: training load is effort × minutes per day; a session without an effort is estimated from its heart rate when there's a maximum heart rate to go by, counting each minute at the effort of its zone (1 below zone 1, then 2, 3, 5, 7, 9 for zones 1 to 5) from the time at each heart rate kept with its recording, else from its average, and counted as estimated (sessions with neither are counted separately), with 7- and 28-day exponentially weighted averages and their ratio once there are four weeks of history; the normal range for HRV and resting heart rate is the mean ± one standard deviation of the 60 days before each reading (at least 14 readings). The plan's clash check runs in the browser (`lib/clashes.ts`) over what the plan page already has: planned workouts, the weekly schedule, logged activities (each with `leg_sets`, its sets for exercises in the legs category) and templates (each with `last_effort`, the effort of the last session of it with one). Readiness (`/insights/readiness`) judges the day from today's HRV and resting heart rate against that normal range, last night's sleep against the 14 nights before (under 6 h, or 1.5 h under the usual), yesterday's load ratio (above 1.5), Garmin's training readiness (under 50) and ongoing symptoms: an illness means rest, three cautions mean rest, one means easy; a planned workout is hard by the words of its tags (first) or title (`services/planning.is_hard`). The weekly report compares a week with the average of the four weeks before it. Time in heart-rate zones per week is summed from the time at each heart rate kept with each recording when it's stored (`activity_streams.hr_seconds`; a sample counts for at most 30 seconds, so pauses don't), so zones for any maximum heart rate need no samples unpacked, grouped as easy (zones 1–2), moderate (zone 3) and hard (zones 4–5). The chart builder asks `/api/v1/charts/series` for one series at a time: a metric's daily average, or a training total per day, week or month with empty buckets as zeros, starting at the first session so "all of it" doesn't mean decades of zeros; saved charts keep only the builder's settings. Strength trends count sets per muscle, once for an exercise's main muscles and half for the muscles that help. Martial arts summarise mat time per week and per discipline (activity types in the martial-arts category, the user's own included); a discipline's current rank is its latest rank milestone, and the training since counts from the day it was awarded, as milestones do.

## 8. Integrations

### 8.1 Connectors

A connector has three parts: a sign-in flow, a sync job that keeps cursors, and a mapping into the common data model. Each person's link is a `connections` row (status, cursors, last sync, last error, a pause after rate limiting); `connector_items` records every remote record fetched and what it became, so nothing is fetched twice, and an activity you deleted isn't brought back. Files from a connector go through the same pipeline as uploads (§8.3), so they are archived, parsed, de-duplicated and matched (§8.4) the same way. Settings → Garmin Connect shows the link's state, last sync and any error, with Sync now.

### 8.2 Garmin Connect (Phase 2)

Garmin offers no API for individuals; its developer program only accepts businesses and institutions. openVitae therefore uses the unofficial `garminconnect` library, which logs in the way Garmin's mobile app does. In March 2026 a change to Garmin's login broke `garth`, the login library most Python Garmin tools relied on, and `garminconnect` 0.3 replaced it with its own login. Garmin could break it again at any time, so:

- The library version is pinned (`garminconnect==0.3.16`) and upgraded deliberately. Everything that touches it is in `services/garmin.py`; the sync works against a small session interface, which the tests fake.
- The user enters their Garmin password once in the web UI (Settings → Garmin Connect; browser sessions only, never access tokens). It is passed to Garmin and dropped. When Garmin asks for a two-factor code, the library keeps the half-finished sign-in in its client object, so that object waits in memory for up to 10 minutes (5 tries) for the code. Only the resulting tokens are stored, as `/data/secrets/garmin/<user id>/garmin_tokens.json`, written by the library with owner-only permissions (0600 in a 0700 folder) and never through a symlink. The library refreshes them when they near expiry.
- When Garmin stops accepting the tokens, the link shows "signed out" and asks for a new sign-in; when it answers 429, syncing pauses for an hour (Sync now tries once anyway); other failures are shown and retried next time. Nothing else in the app depends on the connector.
- Requests are sequential, one a second (`OPENVITAE_GARMIN_REQUEST_DELAY_S`), and a sync runs every hour (`OPENVITAE_GARMIN_SYNC_MINUTES`), plus on demand. Each run handles at most 25 activities and 14 days of daily data: first what's new, then history.
- History: a new link fetches the last 30 days; picking an earlier "fetch history since" day makes later runs work back to it, a 30-day window of activities and a batch of days at a time.

What is synced:

- **Activities:** the original FIT file of each new activity, imported through the recordings pipeline (§8.3), with Garmin's activity name as the title when there is none, and the shoes picked in Garmin Connect when gear here has that name (or alias): they beat the type's default on a new activity, and only fill a gap on one logged by hand. Activities typed in on Garmin's website have no file and come from their summary instead (type, time, distance, heart rate, calories). A failed download stops the run rather than settling for the summary.
- **Daily wellness**, as measurements dated by Garmin's calendar day: resting heart rate, overnight HRV, sleep duration and score, Body Battery (the day's high), average stress, steps, VO2 max and the morning training readiness. The last three days are fetched again on each sync, because Garmin finalises sleep and HRV after waking. A reading entered by hand for the same metric and day wins; Garmin's "not enough data" values are skipped.
- **Strength sets:** a FIT file's active `set` messages become logged sets (§8.3), only when the activity has none yet, so sets logged in the app win. Garmin's exercise category and name are matched to the library by name, then by a small map of categories to library exercises; anything else becomes a new library exercise, flagged as added from a watch. Weights recorded in pounds are snapped to the nearest half pound, undoing the FIT file's rounding.
- **Training status and race predictions,** once a day, kept on the connection with the day they're from: the primary device's status phrase (Productive, Maintaining, …) and the 5 km, 10 km, half and full marathon times. `GET /insights/garmin` returns them; the UI shows them beside openVitae's own load and predictions, not instead of them.

Optional write-back (later): manual weigh-ins can be pushed to Garmin Connect so its calorie and VO2 max calculations use current weight, and planned workouts can be pushed to the watch.

If the connector breaks, FIT files exported from Garmin Connect can still be imported by hand.

### 8.3 FIT, GPX and TCX import (Phase 2)

Files arrive by upload (any number of files, or .zip and .gz files of them, including a whole-account export with zips inside the zip) or through the import folder. The same pipeline will handle files fetched by connectors. For each recording:

1. **Recognise it:** by extension, else by content. Already-imported files and other copies of the same recording are reported as duplicates.
2. **Read it:** FIT with Garmin's official SDK (`garmin-fit-sdk`, pinned), GPX and TCX with defusedxml. A multisport FIT file becomes one activity per sport (transitions are dropped). Totals a file doesn't state are worked out from its samples: distance along the track, moving time (above 0.5 m/s), climbing (lightly smoothed, ignoring changes under 2 m), time-weighted heart rate and cadence. Cadence is stored as steps per minute; devices that count one foot are doubled. A FIT file that isn't an activity (sleep, daily monitoring) is skipped; a damaged one is imported as far as it can be read, with a note.
3. **Fill in the activity:** the type comes from the sport and sub-sport (trail and treadmill runs, stair climbing, strength, yoga…), unless the device's name for the activity matches one of the user's types (a watch profile called "BJJ"); a type the device can't name becomes "other", and a GPX file without one is guessed from speed. The time zone is the profile's, unless the recording happened where the clock differs (travel): then it's the zone where it started, looked up offline from its first position (`tzfpy`; the boundaries are OpenStreetMap-derived data under the ODbL, credited in NOTICE), or, without positions, a zone with the UTC offset a FIT file recorded (`Etc/GMT±n` for whole hours, a zone such as `Asia/Kolkata` for part hours). GPX and TCX files record no offset, so their position is what tells. Values outside the limits manual entry accepts are left out, so every record can be exported and imported again. Gear marked as the default for the type, and in use on that day, is assigned.
4. **Match it** to an activity already logged for the same session (§8.4), or add a new one; then store the laps and samples, archive the original (§6.9) and link the activity to the plan.

Each recording is committed on its own, so one bad file doesn't stop the rest, and each gets an outcome: new, matched, already imported, skipped or failed, with the reason.

The **import folder** (`/data/import`) is checked every few minutes (`OPENVITAE_IMPORT_INTERVAL_MINUTES`, 0 turns it off). With one account, files go straight into it; with several, into a folder named after the username. Files changed in the last 30 seconds are left for the next look, in case they're still being copied. Afterwards each file is moved to `imported/`, or to `failed/` with a `.txt` note listing what went wrong.

### 8.4 Matching and merging

The same session can arrive more than once: logged by hand, imported from a spreadsheet, then recorded by the watch, or the same recording as a FIT file and a GPX export. A recording matches an existing activity (within a day of its date) when:

- the types are compatible: the same type, any two kinds of run, a walk and a hike, or either side "other" (devices use it for what they can't name), which then needs the times to agree;
- and the times overlap for at least half of the shorter session; an activity with a start time but no duration matches a recording starting within 10 minutes of it;
- or, for an activity with only a date: the same day, with distances within 5%, else durations within 20%, else nothing to compare.

The best match wins (the most overlap). The result is one activity:

- An activity entered by hand takes the device's measurements (start time, elapsed and moving time, distance, climbing, heart rate, cadence, calories) and its samples and laps.
- One that already has a recording keeps it; a second recording only fills empty fields and is kept as an extra file.
- What only the user knows (type, title, effort, notes, gear, terrain, strength sets, symptoms) is never overwritten; empty title, effort and terrain are filled from the file.
- A match can be undone: the recording keeps the values it replaced (`activity_files.replaced`), and Separate on the activity's recording turns it back into an activity of its own (with its samples and laps) while the other gets its values back.

For example, a strength session logged set-by-set in the app gains heart rate, duration and calories from the watch's recording of the same session.

### 8.5 Weather and place names (Phase 2)

- Weather at the start of an activity (temperature, feels-like temperature, humidity, wind, precipitation and conditions) comes from Open-Meteo, which is free for non-commercial use and needs no key: its archive for older days, its forecast service for the last few (the archive lags behind). It's off unless switched on in the profile. Only the start of the route, rounded to 0.1° (about 10 km), and the day are sent; the hour nearest the start is used. A background job (every 15 minutes, `OPENVITAE_WEATHER_INTERVAL_MINUTES`) looks up 20 activities at a time, newest first, one request a second. The result is kept in the activity's `extra.weather` and fills temperature and humidity only when they're empty. A day Open-Meteo has nothing for is marked and not asked again; an outage is retried later.
- Planned: place names ("Town, State") from an offline reverse geocoder built on the GeoNames cities dataset, so coordinates never leave the server for this purpose.

### 8.6 Notifications (Phase 3)

Notifications go through ntfy, which is self-hostable and has apps for iOS and Android, including Android without Google services. Each person can set an ntfy topic URL (Settings → Notifications), with an access token for a protected topic, stored encrypted with the server key. An hourly job sends what's due: the weekly summary (a few lines from the weekly report, on the first day of the week from 7:00 local time, once) an alert when gear passes its retirement distance (once per piece of gear), and two opt-in alerts sent between 7:00 and 21:00 local time: a reminder when the latest weigh-in is a chosen number of days old (once per gap; never without any weigh-in), and a word when the load ratio passes 1.5 (once, then again only after it has been back at 1.3 or under). "Send a test" checks the topic. Messages are short and go only to that topic; a public topic on ntfy.sh is readable by anyone who knows its name, which the settings say. Instead of ntfy, notifications can go through Apprise (pinned 1.x), which reaches Telegram, Pushover, Signal, email and many more: its address carries the service's credentials, so it is stored encrypted, checked by Apprise before saving, never sent back to the browser (only the services' names are), and left out of failure messages; switching channel forgets the other channel's address and token. The third channel is the app's own notifications (Web Push): each phone or computer where they're turned on gives its browser's subscription (an address at Apple's, Google's or Mozilla's push service, and its keys), kept in `push_devices`. The server signs its requests with a P-256 key made on first use (`secrets/vapid.pem`; VAPID, RFC 8292: a 12-hour token for that push service, naming the app's address) and encrypts each message for that browser alone (RFC 8291, aes128gcm, through http-ece), so the push service can't read it; the service worker shows it (`public/push.js`, loaded into the generated one). Messages are cut to fit in 4 KB and kept by the push service for a day while a device is off. A device whose subscription has ended (404 or 410) is forgotten, and a message counts as sent once any device has it, so it isn't repeated. Signing out ends the subscription on that device. On Android, browsers' push goes through Google Play services, which ntfy doesn't need.

### 8.7 LLM features and MCP (Phase 4)

- **Tool layer:** a set of read-only query functions that return compact summaries: activities in a range, weekly volume, exercise progression, body and recovery trends, plan status, races and goals. Returning summaries instead of raw tables keeps small-context local models usable.
- **MCP server:** the tool layer exposed over the Model Context Protocol (Python `mcp` SDK, pinned) at `/mcp`, so any MCP-capable assistant can analyse the data. It speaks Streamable HTTP, stateless with JSON responses, and is added as a route at exactly `/mcp` (no redirect). A gate in front checks the personal access token (`Authorization: Bearer ovt_…`; 401 otherwise) and passes the user to the tools, which run their database work in a worker thread with the person's own types and metrics. For an assistant token it also passes the kinds of data the token may see: each tool belongs to one kind and refuses callers without it, and the tools that mix kinds (the weekly report, goals) leave out what isn't shared, as for the coach. Assistant tokens only work at `/mcp`; read and read-and-write tokens also work there, and see everything. The SDK's Host-header check is off: it only allows localhost, and the token already rules out DNS-rebinding attacks. Every tool is read-only and says so in its annotations; write tools (e.g. "log this workout") would come later, off by default.
- **In-app coach:** a chat with tool calling. Providers are configured in settings: any OpenAI-compatible endpoint (Ollama, LM Studio, llama.cpp, vLLM or a hosted service) or Anthropic's API. API keys are encrypted at rest. The coach calls the MCP server's own tools in-process (the acting user comes from a context variable the coach sets, since there is no MCP request), offering only those of the kinds of data the person shares. Each kind is Always, Ask or Never: a tool of a kind set to Ask stops the conversation part-way (in memory, for 15 minutes, one per person) and the person is asked; allowed once, always (saved in the settings) or not, it goes on from where it stopped, and a declined tool answers the model with a refusal. The tools that mix kinds see only Always and the kinds allowed for that question. Each answer keeps the tools used and exactly what they returned, which is what the model saw. Provider calls go through one replaceable function, so tests script the model. Logging from a note uses the same model differently: one forced tool call whose arguments are a form (a workout's sets, other activities, measurements), never run; the server checks the form against the exercise library, the catalog and the usual limits and returns a proposal, with anything left out explained, and nothing is saved until the person confirms. The library's exercise names go to the model only when training or the profile is shared with the coach. Photos work the same way too: a photo of a nutrition label, a supplement label or a meal is made small on the phone (at most 1,600 pixels, as a JPEG), sent to the model with the instructions and nothing from the log, and never stored; the model fills in a new food, a new supplement or an estimate of the meal, which the server checks like any request before returning it to be checked. It needs a model that takes images (with Ollama, a vision model). Plan drafting works the same way: the server sends a compact picture (six weeks of training a week at a time, what's planned in the window, races ahead, the strength templates' names) with the request, and checks the proposed workouts before showing them; only those the person ticks are planned, and only with training and plans shared. An opt-in weekly review runs as an hourly job: from 7:00 on the first day of the week it asks the coach about the week before, keeps the question and answer in the conversation, and sends the answer through the notifications if they're set up; if the model can't be reached it tries again the next hour, until the week is over.
- **Proposals, not writes:** generated plans and parsed natural-language logs are shown as proposed changes for the user to approve.
- **Privacy:** per-category sharing controls and a preview of exactly what will be sent. A typical NAS cannot run a useful model, so local models run on another machine on the LAN (e.g. a desktop with a GPU). Cloud providers are used only by explicit opt-in.
- Responses carry a not-medical-advice notice.

### 8.8 Export and import (Phase 1)

All data can leave the server in an open format and come back in the same format.

- **Export:** a `.zip` with one CSV file per kind of record (`activities.csv`, `strength_sets.csv`, `exercises.csv`, `templates.csv`, `template_items.csv`, `gear.csv`, `measurements.csv`, `profile.csv`, …) and a `manifest.json` with the format version and export time. Files are UTF-8 with a header row; dates and times are ISO 8601; values are in SI units named in the column (`distance_m`, `duration_s`, `load_kg`); every row keeps its UUID, and references use those ids.
- **Import:** accepts the whole `.zip` or a single CSV from it. Rows are matched by id: new ids are added, existing ones updated, so importing the same export twice changes nothing. Exercises, templates and supplements are also matched by name, so a fresh server's starter exercises are adopted rather than duplicated; device records are also matched by source and external id. Rows without an id are always added. Tables load in dependency order (exercises and gear before templates and activities; activities before sets, races and planned workouts). Every row is validated like an API request; a preview reports what would be added, updated or rejected, with file and line, and if any row is rejected nothing is saved. Import never deletes.
- **Spreadsheets:** a training workbook (.xlsx) is converted to the same files on upload and then imported the same way, preview first. Sheets are recognised by name and columns by header; formulas made only of numbers are evaluated exactly (so `=160.5/2.2` is read as pounds), and ids are derived from what each row is about and its place among the rows about the same thing (the second run on a day), not from its row number: a second import changes nothing, and an import after editing the workbook (rows added, sorted or corrected) updates what changed rather than adding it again. Records an earlier import made whose ids differ (from before this scheme, or a row that moved among those of its day) are kept: a row takes one of the same day (and metric, for readings; the same kind first, for activities) that no other row claims. openpyxl parses the file, with defusedxml guarding against hostile XML.
- **Other apps' files:** measurements from any CSV file or spreadsheet (Settings → Your data → Measurements from another app). The server reads the columns and guesses which is the date (and time), how dates are written, and which hold which metric in which unit (kg or lb, cm or in, hours or minutes) from the column names; the person checks and changes that, and the readings become rows of `measurements.csv` imported the usual way, checked first, with problems given by the file's own line and column. Each reading is known by its metric and time (source `import`; a second reading at the same time, or a second one on a day without times, by its place among them), so importing the same file, or an overlapping one, again changes nothing. Activities work the same way through `activities.csv`: the columns are guessed as fields (type, title, duration, moving time, distance, climb, heart rate, calories, cadence, effort, notes) with units, each value of the type column is matched to an activity type (one of the person's by name, or a common name such as "Ride"; the person can change it), and each activity is known by a hash of its row (source `import`); one that the session matching (§8.4) finds already here from another source is left out and counted, and a row that changed since an earlier import (a new title, say) updates the activity that import made of it, when no other row of the file still owns that activity.
- Meal photos are in the export only when asked for (`/api/v1/export?photos=true`): `meal_photos.csv` and a `photos/` folder of JPEGs, written to a temporary file and streamed. An import reads them from the uploaded .zip as their rows come (the .zip is read from the spooled upload, up to 2 GB), checks each like an upload, and removes the ones it wrote if the import is rolled back.
- Recordings aren't in the export (they can be gigabytes); they stay in `/data/files`. `activities.csv` keeps each activity's source and external id, so after a restore, putting the original files in the import folder attaches their laps and samples to the restored activities again.
- Personal access tokens and two-factor secrets are never exported.

## 9. Security

openVitae holds health data, and is designed to be safe when reachable from the internet through a reverse proxy.

- First-run setup creates the owner account; registration is otherwise closed. The welcome steps that follow are marked done on the profile, so Home sends a new account there once (accounts from before them count as done).
- Passwords are hashed with argon2id. Optional TOTP two-factor sign-in, recommended for internet-facing installs, has single-use recovery codes and replay protection. Recovery codes are stored as their SHA-256 signed with the server key (HMAC), so a leaked database alone doesn't let anyone try codes offline. A new password signs out every other session and, unless the person clears the box, revokes their access tokens; the command-line reset always does both. Wrong codes are limited to 10 per day.
- Sessions are server-side (revocable) and carried in an HttpOnly, Secure, SameSite=Lax cookie with idle and absolute expiry.
- First-run setup needs a one-time code that the server writes to its log at start (or `OPENVITAE_SETUP_CODE`), so whoever reaches a new install first can't claim it; wrong codes count toward the per-address limit.
- Failed logins are rate-limited per client address and per username: 10 in 15 minutes. A browser that signed in before carries a signed device cookie, and its failures count on their own, so someone guessing passwords elsewhere can't lock the owner out of the devices they already use (OWASP's "device cookies"); the cookie proves nothing else. For a new device during such a lockout, `openvitae trust-device <username>` prints a link, signed with the server key and good for 15 minutes, that gives the browser that opens it a device cookie; it still has to sign in. Only keys with recent failures are kept in memory. Behind a reverse proxy, the client address is the one the proxy saw (the compose file trusts Docker's networks for `X-Forwarded-For`, never `*`).
- CSRF protection: on top of SameSite cookies, state-changing requests must carry a custom header that cross-site pages cannot send.
- Personal access tokens, for scripts and phone shortcuts, are sent as `Authorization: Bearer ovt_…` (a header cross-site pages can't send either, so such requests skip the CSRF header). Making one needs the password; it is shown once and only its SHA-256 is stored. A token is read-only (GET only) or read-and-write, may expire, and can be revoked. Tokens never reach sign-in, two-factor or token settings: those need a browser session.
- Security headers: a strict Content Security Policy (scripts only from the app itself, plus compiling the barcode reader's WebAssembly), frame denial, no referrer, and a restrictive permissions policy.
- Forwarded headers are trusted only from configured proxy addresses.
- Secrets kept in the database (two-factor seeds, later LLM keys) are encrypted with a server key generated on first run in `/data/secrets`. Connector tokens are files with owner-only permissions; connector passwords are never stored.
- Uploads have limits: request bodies are refused past 64 MB (2 GB for recordings, which may come as a .zip of many) before they're read; imports, recordings and photos have their own smaller limits; a .zip that would unpack to more than 512 MB isn't opened, and recordings in a .zip are checked one by one. GPX and TCX files are parsed with DTDs forbidden.
- Requests to other servers (the coach's model, ntfy, Web Push, weather, food lookups) read at most a few megabytes of reply, and those that carry credentials (an API key, a token) don't follow redirects, which would take the credentials along.
- Backups contain health data and should be stored encrypted (e.g. an encrypted backup task on the NAS).
- Nightly backups are lean: `activity_streams.data` is emptied in the copy for streams whose original file is kept (most of the database's size), and at start the server rebuilds empty streams from their files in the background, so restoring one needs the data folder's `files/` too. Pre-migration and manual backups are complete.
- Addresses a person sets (the coach's model server, an ntfy topic, the push endpoints a browser registers) could be used to reach other machines on the server's network. The owner may (a model on the home network is the point); anyone else only reaches public addresses, unless the owner allows them. `openvitae.outgoing` checks the address a name resolves to as each connection is made (so a name can't be pointed elsewhere between a check and the request, and redirects are checked too) and refuses loopback, private, link-local, shared and reserved ranges; saving such an address gives an error straight away. Apprise makes its own connections, which can't be checked this way, so it's only for people allowed the home network.

A first security review (October 2026) ran bandit on the server code and pip-audit and pnpm audit on the dependencies: nothing to fix there. It added the request and .zip limits above. CI runs pip-audit on the locked server dependencies with every change. Still to do before a public release: a review by a person.

## 10. Deployment

- Image: `ghcr.io/sciomics/openvitae`, built for linux/amd64 and linux/arm64.
- One container listening on port 8000, with one volume mounted at `/data`:

  ```
  /data
  ├── openvitae.db     SQLite database (plus WAL files)
  ├── files/           original FIT, GPX and TCX recordings
  ├── import/          recordings put here are imported, then moved to imported/ or failed/
  ├── backups/         database snapshots
  └── secrets/         server key, and connector tokens (garmin/<user id>/)
  ```

- Configuration is through environment variables (`OPENVITAE_*`). `PUID`/`PGID` match the NAS user that owns the data folder, and `TZ` sets the timezone.
- HTTPS is terminated by the reverse proxy (e.g. Synology DSM's built-in reverse proxy with a certificate for the app's subdomain). PWA installation requires HTTPS.
- Startup: if migrations are pending, take a backup, apply them, then serve.
- Backups: a nightly consistent snapshot of the database (`VACUUM INTO`), keeping the last 14 by default. Copy `/data` off the server with your usual backup tool.
- Step-by-step Synology instructions are in [DEPLOYMENT.md](DEPLOYMENT.md).

## 11. Frontend

- Mobile-first layouts, large tap targets for logging mid-workout, and automatic dark mode.
- Server state lives in TanStack Query; there is no separate client-side store of record.
- API types are generated from the backend's OpenAPI schema (`scripts/gen-api.sh`). CI fails if they are out of date.
- PWA: the app shell is cached for instant start. The tabs' own screens come with the app's start; the other screens, and the charting library with the first chart, load on first visit (from the offline cache, which keeps them all), so a phone has about a third as much to read when the app opens. A workout in progress is saved on the device (localStorage) after every change and saved to the server when it's finished. The app also keeps a copy of what it needs to open without a connection (who's signed in, the profile and catalogs, templates and exercises, supplements, recent foods and today's views) in localStorage; it's shown only when the server can't be reached, so screens otherwise always start from the server's data. Weigh-ins, readings, supplement ticks and food entries made without a connection go to an outbox on the device and are sent in order once the server answers, even after the app was closed. The offline copy takes at most about 1.5 million characters of the browser's few megabytes, and when storage runs out anyway it's dropped to make room for the workout or the outbox; if there's still no room, the app says so. Client-generated IDs mean retries can't duplicate anything. The server remains the source of truth.
- Target platforms: iOS Safari (installed with Add to Home Screen) and Chromium-based Android browsers, including GrapheneOS's Vanadium. Both are tested before each release.
- An activity opens on a read-only summary (`/activities/:id`); its form is at `/activities/:id/edit`. With samples, the summary shows the route drawn as an SVG line from the coordinates, with no map tiles (so positions never reach a map service); pace (speed for rides), heart rate and elevation as small charts on one distance axis that share a hover position; splits per kilometre or mile worked out from the samples, and the device's laps; and time in five heart-rate zones (50–100% of the maximum heart rate from the profile, or estimated from age as 208 − 0.7 × age). The original files can be downloaded from it.

## 12. Testing

- Backend: pytest with a temporary SQLite database per test, API tests through the FastAPI test client, and a migration test checking that an upgraded empty database matches the models.
- Importers and parsers are tested against synthetic fixtures generated in the test suite. **Real personal data never goes into the repository.**
- Frontend: Vitest for logic.
- End-to-end: Playwright tests (`frontend/e2e`) walk through the main flows in the built web app, on phone-sized Chromium and WebKit (the closest to iOS Safari): setup and sign-in with two-factor, activities and gear, body measurements with charts (also in dark mode), strength templates and workouts, supplements, export and import, and the PWA manifest and service worker. Each test starts the real server on a free port with an empty database, so tests are independent and run in parallel; data a test doesn't exercise is created through the API. All test data is made up.
- CI on every push: lint, type check, tests (including the end-to-end tests), API-type freshness and a Docker build. Pushes to `main` and version tags publish multi-arch images.

## 13. Open questions

- **Strength sessions:** is a template usually done as one pass (each line is one set) or as several rounds? The model supports both; the answer decides the logging UI's default.
- **Stream storage format:** compressed blob in SQLite or Parquet files. To be decided in Phase 2 with real FIT data.
