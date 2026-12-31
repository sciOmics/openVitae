# Roadmap

> openVitae is in early development. Phases are ordered by dependency and value, not by date. Each phase ends with a concrete "done when" test. Design details are in [ARCHITECTURE.md](ARCHITECTURE.md).

## Vision

A private, self-hosted training log for hybrid athletes. Running, strength, martial arts and mobility live in one place alongside body composition and recovery data. Activities import automatically from Garmin watches, charts answer real questions, and optional LLM coaching works with local or cloud models.

## MVP definition

The MVP replaces a spreadsheet-plus-notes workflow:

- **From the spreadsheet:** runs, other workouts, body measurements, resting heart rate and HRV, a training plan, shoe mileage and a fuel list.
- **From notes:** strength templates, a weekly schedule, races, goals and milestones.
- **New:** set-by-set strength logging, which neither tool did well.

## Phase overview

| Phase | Theme | Done when |
|---|---|---|
| 0 | Foundations | The app runs on the NAS behind HTTPS, installs on iOS and Android, and backs itself up nightly |
| 1 | MVP: logging, history import, plans | Two weeks of training logged without opening the spreadsheet or notes |
| 2 | Automatic data: Garmin and FIT | Watch activities and daily recovery data appear without typing |
| 3 | Analytics and insights | Questions like "is this pain related to mileage or shoes?" are answerable from charts |
| 4 | LLM coaching and MCP | A useful weekly review arrives without opening a chart |
| 5 | Food and calorie tracking | A meal can be logged in under a minute, and energy balance can be compared with the weight trend |
| 6 | Public release | Someone else can install it from the docs alone |

Phases 3–5 are independent and can be reordered. The MCP server (Phase 4) is small and can be pulled forward as soon as Phase 1 data exists. The public release can happen any time after Phase 2 is stable.

## Phase 0: Foundations

- [x] Repository layout and tooling (uv, Ruff, pytest; pnpm, ESLint, TypeScript)
- [x] FastAPI app: configuration, SQLite (WAL), Alembic migrations applied at startup, health endpoint
- [x] Owner account setup, login and logout, server-side sessions, login rate limiting, CSRF header check, security headers
- [x] Nightly database backups with rotation, plus a backup before migrations
- [x] Web app shell: React + Mantine, routing, setup and login screens, generated API client, dark mode
- [x] PWA: manifest, icons, service worker
- [x] Docker image (multi-stage, PUID/PGID, health check) and example Compose file
- [x] CI workflow: lint, type check, tests, API-type freshness, Docker build; multi-arch publish to GHCR
- [x] Deployment guide for Synology (Container Manager, reverse proxy, permissions)
- [x] First green CI run on GitHub, with the image published to GHCR
- [x] TOTP two-factor authentication, with recovery codes and a password change screen
- [x] Deployed to the NAS behind HTTPS (December 2026)
- [x] Installed as an app on iOS (December 2026)
- [ ] Installed as an app on GrapheneOS

## Phase 1: MVP

### 1a. Logging

- [x] Profile and display units: distance, body weight, lifting weights, temperature, week start, time zone and height.
- [x] Activities of any type, from a seeded list. Manual entry parses durations (`52:17`) and units, shows pace live, and takes effort (RPE), heart rate, conditions, terrain, location and notes. The list goes back half a year at a time, and a search finds activities from any time by the words in their title, notes or place.
- [x] User-defined activity types (Settings): a name, a kind and whether it has a distance; usable everywhere a type is, renamed without losing what was logged, archived when no longer used.
- [x] Gear: shoes with a retirement threshold, a default per activity type, aliases and merging; mileage is derived.
- [x] Measurements: quick entry for weight (lb or kg) and body fat together; resting HR, HRV and waist; smoothed trends, 30-day change and BMI; chart with a readings table. Each measurement can be turned off (December 2026); a new account starts with body weight and what a watch brings in, and with only a few of the optional screens.
- [x] Custom metrics (Settings), e.g. blood pressure or lab values: a name, unit, precision, which way is better, and the range of sensible readings; charted, summarised and usable in goals like the built-in ones.
- [x] Exercise library (seeded with common exercises, editable, create from the picker) and templates. Templates cover:
  - ordered lines done top to bottom, one set each; repeated exercises are extra lines, and supersets or circuits are expressed by order;
  - per-side sets;
  - load kinds: weight with unit and one or two implements, levels (bands, stack positions), bodyweight, timed holds and carries;
  - rotation groups with an "up next" suggestion;
  - a note on a line (how to set up, a cue, a link to a video), shown with the exercise while doing it.
- [x] Workout logging: start from a template or blank, with sets pre-filled from last time (else the template's targets, else the exercise's history). Tap to complete a set, edit the actual numbers, rest timer. The workout lives on the device until it's finished, can start offline from the cached templates, and saves in one retry-safe request. Sets can be corrected afterwards. A card per exercise with a line per set (last time, weight, reps, tick), a step-up button such as +2.5 kg, sets slid left to delete with an undo, and the tab bar hidden for a Finish bar.
- [x] Without a connection: the app opens from a copy of what it needs kept on the device (shown only when the server can't be reached), and weigh-ins, readings, supplement ticks and food entries wait in an outbox on the device, sent in order once the server can be reached.
- [x] Routines (stretching, yoga, rehab): templates of timed holds and reps, followed one step at a time. Holds count down each side in turn, with a short pause to switch sides and a get-ready countdown before the next hold; reps are tapped off; a hold with no target runs as a stopwatch. Pause, skip, back, sound cues and vibration, and the screen stays on. The time actually held is what's saved. Mobility, yoga and rehab templates open this way; any workout can switch between it and the list of sets.
- [x] Supplements: a list with dose, unit and schedule (daily, training days, as needed), a one-tap "taken today" checklist on the home screen (tap again to undo), streaks for daily ones and a four-week history strip. Optional protein and calories per dose, so shakes count toward food totals later.
- [x] Symptoms log: pain, injuries, illness and fatigue, with where, how bad (1 to 10), when it started and ended (ongoing until then), notes, and the activity it came from; logged from the Symptoms page or from the activity itself.
- [x] Export everything as CSV, one file per kind of record (profile, activities, sets, exercises, templates, gear, measurements, supplements, races, training plans, planned workouts, the weekly schedule, goals, milestones, the fuel library, symptoms, and your own activity types and metrics), bundled in a .zip; and import the same files back. Import accepts the whole .zip or a single CSV from it, previews what will be added or updated before saving, and is idempotent: records keep their ids, so re-importing an export changes nothing. Used for backups, moving servers and bulk edits in a spreadsheet.

### 1b. History import

- [x] A spreadsheet importer with a preset for the original workbook layout (sheets found by name, columns by header). It covers runs and their shoes, other activities, body, heart, the plan (done runs linked to the run logged that day), the fuel list, and height and goals from the notes. Upload the .xlsx in Settings → Your data for the usual preview, or convert it on the command line (`openvitae convert-workbook`). Ids are derived from what each row is about, so importing the same workbook again changes nothing, and importing it after editing it updates what changed.
- [x] Data clean-up during import:
  - original units are recovered exactly (weights typed as `=lb/2.2`, times as `=min+sec/60`);
  - dates win over weekday labels;
  - "NA" and "Not measured" become empty values.
- [x] Name reconciliation: the preview lists how activity names were mapped to types; duplicate shoe names can be merged under Gear.
- [x] Tests run against a synthetic workbook generated in the test suite.

### 1c. Planning and views

- [x] Training plans: planned workouts (one-off or repeated weekly) with a time of day, targets, tags and notes, optionally grouped into a plan with a goal race. Logged activities fulfil them automatically (same day and kind; any run fulfils a planned run; a template workout prefers the plan for that template; the time of day breaks ties), and they can be marked done or skipped, or unlinked, by hand. A week-by-week calendar under Activities → Plan shows each day's plan, what was done and anything unplanned, with "x of y done" and planned distance per week, and Start (template workouts) or Log on what's due.
- [x] Weekly schedule with rotation suggestions ("next: Upper A"): the usual week (e.g. Tuesday morning: the Upper rotation; Thursday evening: yoga) shows up in the plan and on Home on days the plan leaves open, with today's next template ready to start. A scheduled workout can be skipped just once, turned into a planned one, or fulfilled by whatever matching activity gets logged.
- [x] Races: upcoming and past, with distance presets, kind, status, a countdown, goal and finish times, and the race-day activity.
- [x] Goals and milestones. Goals: a measurement at most or at least a value (judged on its smoothed trend), a run distance under a time (from any run at least that long, at its pace, and race results), a lift's estimated one-rep max, or anything else (done with a race, or by hand); each with progress since its start date, how far is left, the date it was reached, and an optional deadline. Body charts draw the open goal as a line. Milestones: dated ranks, memberships and achievements, with the sessions and hours of their discipline since (or during) each.
- [x] Fuel library: gels, chews, bars, drink mixes and real food, with carbs, sodium, caffeine and calories per serving, a rating and a buy-again verdict.
- [x] Today view (Home): today's planned and scheduled workouts with Start or Log, the next template in the rotation, the countdown to the next race, shoes near the end of their planned life, supplements to take, and the latest body and recovery numbers with their 30-day trend. A row of quick-log buttons (weigh-in, food, journal, activity) opens each as a sheet over Home.
- [x] Charts: weekly running distance (planned vs done), weight and body fat with trend and goal lines, and lift progression per exercise (estimated 1RM and top set per workout, records and history, from the exercise library or any logged set). Every chart has a table view.
- [x] Personal access tokens for scripts and phone shortcuts (Settings → Sign-in and security): read-only or read-and-write, with an optional expiry; made with the password, shown once, stored only as a hash, revocable, and never usable for sign-in, two-factor or token settings.

## Phase 2: Automatic data

- [x] FIT, GPX and TCX import: upload under Activities → Import (files, or .zip and .gz files of them, including whole-account exports) or through the import folder, checked every few minutes, which moves each file to `imported/` or to `failed/` with a note. Originals are kept and can be downloaded; laps and second-by-second samples are stored; duplicates and other copies of a recording are recognised. Types come from the sport, or from a watch profile named like one of your types; the device's time zone is kept when travelling; default gear is assigned.
- [x] Matching recordings to activities logged by hand or imported from the spreadsheet: same session when times overlap (or, for date-only entries, same day with distance within 5%). Device measurements fill in the activity; effort, notes, gear and type stay.
- [x] Undoing a match: Separate on an activity's recording makes it an activity of its own again and restores what was there before. Synced Garmin activities go through the same matching, so the history backfill meets the imported spreadsheet history.
- [x] Activity detail page: the numbers, the route (drawn without map tiles), pace or speed, heart rate and elevation charts with a shared hover, splits per kilometre or mile and the device's laps, time in heart-rate zones (from a max heart rate in Settings, or estimated from age), notes, sets, symptoms and the original files.
- [x] Connections: a link per person with status, cursors, last sync and errors; a record of what was fetched, so nothing comes twice and deleted activities stay deleted; Settings → Garmin Connect with Sync now.
- [x] Garmin Connect: sign-in with two-step verification in the web UI (password never stored; tokens in the secrets folder), hourly and on-demand sync, one request a second, pausing when Garmin asks, history back to a chosen day in batches.
- [x] Activities from Garmin Connect as their original FIT files (matched with what was logged by hand), or from the summary for ones typed in on the website.
- [x] Daily wellness from Garmin Connect: resting HR, HRV, sleep duration and score, Body Battery, stress, steps, VO2 max, training readiness; a reading entered by hand wins. Each of them, and the training status and race predictions, can be left out, and what already came in removed.
- [x] Gear from Garmin Connect: the shoes picked there are used when gear here has that name or alias.
- [x] From Garmin Connect: strength sets from the watch (only when none were logged in the app; unknown exercises are added to the library), training status and race predictions once a day, shown on Load and recovery and Running.
- [x] Weather from Open-Meteo, if switched on in the profile: conditions, temperature, feels-like, humidity, wind and rain at the start, sending only the area rounded to about 10 km.
- [ ] Offline place names.
- [ ] Optional: push manual weigh-ins to Garmin Connect.

## Phase 3: Analytics and insights

- [x] Load and recovery (More → Load and recovery):
  - session load (RPE × minutes) across every sport, per week, with sessions that have no effort counted and pointed out;
  - the acute:chronic load ratio (7- and 28-day weighted averages), with the usual range and a sharp rise marked;
  - HRV and resting heart rate: daily readings, 7-day average and a normal range from the 60 days before, with a plain-words status.
- [x] Martial arts in detail: a session's rounds (number × length) and minutes sparring and drilling (filled in from a class plan's blocks), shown on the activity and summed per discipline; a rank's stripes, with Add a stripe recording a dated promotion on the same belt; and each discipline's techniques covered most from the library.
- [x] Race block (Races → Build-up), for races it's switched on for: week by week through the build-up, the long run (done, or planned for weeks to come), time on feet (runs, hikes, walks), climb and back-to-back days, with the week you're in and the countdown to the taper (one, two or three weeks by the race's distance).
- [x] Clash check in the plan: a hard leg session (effort 7 or more, at least half leg sets; a planned one by its template's sets and last effort) the day before a key run (long run, intervals or race), or the same morning before an evening run, is flagged on both.
- [x] Readiness on Home: go, easy or rest for the day, with the reasons (overnight HRV and resting heart rate against their normal range, last night's sleep against the usual, the load ratio going into the day, Garmin's training readiness, and an ongoing illness, ache, injury or tiredness from the journal); on an easy or rest day, a hard planned session (long run, tempo, intervals, hills, race, sparring, or tagged Hard) can be swapped with an easier one in the next three days or moved to a day without a hard one, in one tap, or kept.
- [x] Device training load: Garmin's aerobic and anaerobic training effect (from FIT files) and training load (from Garmin Connect) are kept with the activity and shown on its page.
- [x] Chart builder (More → Charts): up to three series (any metric, or distance, time, load, sessions or elevation gain over all training, a kind or a type, per day, week or month); series that share a unit share a chart, others get their own with a linked hover; trailing averages over 7, 28 or 90 days; ranges from 3 months to all of it, or chosen dates; a table view; kept in the address and savable by name (exported as charts.csv).
- [x] Running records: the fastest 400 m, 1 km, mile, 5 km, 10 km, half and full marathon within each recorded run (interpolated between samples), ranked on the run's page and listed under More → Running records.
- [x] Running (More → Running): race predictions for 5 km to the marathon from the fastest efforts of the last 12 weeks (Riegel's formula, only from efforts a quarter to twice the distance), distance per week, and aerobic efficiency (speed ÷ heart rate) per run with its trend; each run's page shows its efficiency and pace:heart-rate decoupling.
- [x] Running: time in heart-rate zones per week (easy, moderate and hard, from recorded runs' samples), with the last four weeks' split.
- [x] Strength trends (Workouts → Trends): sets per week by kind of exercise (push, pull, legs, core…) against the 12-week average, workouts a week and weeks in a row, and the bests beaten (estimated 1RM, heaviest, most reps, longest hold) in the unit they were lifted in.
- [x] Strength: sets per muscle (Workouts → Trends), counting once for an exercise's main muscles and half for those that help; the starter library says what each exercise trains (existing libraries were filled in by name), and any exercise's muscles can be changed in its form.
- [x] How hard each strength set was, as reps left in the tank (optional, Easy to Failure); next time the exercise's card suggests going up a step, a rep more, or staying, and the coach and the exercise's history see it.
- [x] Symptoms vs mileage, gear, terrain and load: each symptom's page shows the two weeks before it started against the eight weeks before those (running and load per week, longest run, the load ratio that day, terrain, the shoes and how far they'd gone), and weekly running around it with the symptom shaded.
- [x] Goal projections: a measurement goal shows when its smoothed trend would reach the target at the rate of the last four weeks, and whether that's before its deadline.
- [x] Martial arts (More → Martial arts): mat time per week, and per discipline the current rank (the latest rank milestone), how long ago it was awarded, the sessions and hours since, and the ranks before with how long each was held.
- [x] Weekly report (More → Weekly report): sessions, time, running distance and load against the four weeks before, the kinds of training, the plan done, new running records, the weight trend, daily averages of sleep, HRV, resting heart rate and steps against the usual, and the week's symptoms; any week back.
- [x] Notifications through ntfy (Settings → Notifications): the weekly summary on Monday morning (or Sunday), and gear past its retirement distance; the topic's token is stored encrypted.
- [x] More alerts, each opt-in and sent in the daytime: a weigh-in reminder after a chosen number of days, and a word when the training load jumps (load ratio over 1.5).
- [x] Notifications through Apprise as well as ntfy (Telegram, Pushover, Signal, email and many more); its address carries the service's credentials, so it's stored encrypted and never shown again, only the services' names.
- [x] Notifications from the app itself (Web Push), turned on for each phone or computer: each message is encrypted for that device alone and signed with the server's own key; on an iPhone, for the app added to the Home Screen.

## Phase 4: LLM coaching and MCP

- [x] Tool layer of read-only queries that return compact summaries (profile, types and metrics, activities, one activity with laps, best efforts and sets, the weekly report, training load, recovery, measurement series and latest values, running records, goals and milestones, the plan and races, symptoms, strength progress), reusing the API's own functions.
- [x] MCP server at `/mcp` (Streamable HTTP), authenticated with personal access tokens; a read-only token is enough.
- [x] LLM provider settings (Settings → Coach):
  - OpenAI-compatible endpoints (local or hosted) and Anthropic's API;
  - encrypted API keys, and a connection test that sends nothing from the log;
  - per-category sharing (profile, training, body and recovery, symptoms, plans and goals; symptoms off by default), and with each answer, what the coach looked up and exactly what that sent the model.
- [x] Approve lookups before they're sent to the model: done as the coach asking first (below).
- [x] Coach chat with tool calling (More → Coach): the MCP tools, limited to what's shared, up to six rounds of lookups per answer; the conversation is kept until cleared, and the last twelve messages go along with each question.
- [x] A weekly review generated on a schedule (opt-in on the coach card): from 7:00 on the first day of the week, the coach reviews the week before; it joins the conversation and, if they're set up, the notifications, and is tried again hourly through the week if the model can't be reached.
- [x] Plan drafting as proposals the user approves (Plan → Draft): the coach gets the last six weeks a week at a time, what's planned in the window and races ahead, and proposes workouts in one form; they're checked (dates in the window, known kinds, strength templates by name, the usual limits), and only those ticked are added, with client ids. Needs training and plans shared with the coach.
- [x] Natural-language logging ("bench 3×8 @ 135 lb") with confirmation (Coach → Log a note): the model fills in one form from the note; the server matches exercises to the library (same name, singular or plural, or nearly the same spelling), converts units and checks every value; the person ticks what to keep and picks any exercise that wasn't found, then it's saved through the usual endpoints with client ids, so a retried save logs nothing twice.
- [x] The coach asks before it looks: each kind of data is Always, Ask (the first setting) or Never; asked, the person allows it once, always, or not, and the coach goes on from where it stopped.
- [ ] Optional: push planned workouts to the watch.

## Phase 5: Food and calorie tracking

- [x] Custom foods with nutrition per serving (More → Food), searched by name or brand.
- [x] Food search in USDA FoodData Central for generic foods (fruit, rice, chicken…), per 100 g, beyond your own foods; a result fills a new food to check. Works without signing up (DEMO_KEY, low limits); your own free key raises them.
- [x] Recipes (Food → Recipes): ingredients from your foods, by the serving or in grams when a serving's weight is known, or anything else with its numbers; a serving's numbers follow the foods in it (a recipe can go in another, never in itself), and a recipe is logged like any food. In export and import.
- [x] Food barcodes, typed or scanned with the phone's camera (with the browser's own barcode reader where it has one, else a WebAssembly one the app serves, so iPhones and phones without Google's services scan too): found among your foods, or looked up in Open Food Facts to fill a new food for you to check.
- [x] Supplement barcodes: typed in a supplement's form, or scanned from the home checklist to log the usual dose; one that isn't yours yet is looked up in Open Food Facts to fill in a new supplement (a dose of one serving, like "2 capsules", with protein and calories per dose) for you to check.
- [x] Nutrition-facts and supplement labels read from a photo by the coach's model (once the coach is set up, with a model that takes images), into a new food or supplement for you to check; the photo is made small on the phone, goes only to that model, and isn't kept.
- [x] Optional: a meal estimated from a photo by the coach's model, with a word about anything the photo won't show, into a quick entry to adjust before adding.
- [x] Photos of meals: several per meal, in a row under it on the Food day; resized to 1600 pixels on the phone and kept without their location or camera details; moved to another meal or deleted; in the export only when asked for (and brought back by importing it); never sent to the coach.
- [x] Meal logging with quick re-logging of recent and frequent items: by day and meal, from the foods logged most in the last 60 days, a search, a new food, or a quick entry; numbers are kept as logged.
- [x] Calorie and macro targets, with each day's totals against them; supplements with nutrition (protein shakes) count toward the totals. The food log is in export and import, in a "nutrition" tool for assistants, and in the coach's "Food" category (off by default).
- [x] Energy balance (Food → Energy balance): intake against the watch's estimate of energy burned (Garmin's daily total, a new "Energy burned" metric) and the weight trend, a week at a time, and an adaptive estimate of what's actually burned: the last four weeks' average intake minus the weight trend's slope times 7,700 kcal/kg, once 21 of 28 days are logged and there are 4 weigh-ins.
- [x] An in-run fuel log: what was taken during an endurance activity (from the fuel library, or something else), when, with carbs and sodium an hour; it counts toward the day's food.
- [x] A race fueling planner using the fuel library (Races → Fueling plan): products taken in turn at a rate of carbs an hour from a first minute, under an optional caffeine limit, over the goal or an expected time; the schedule, totals and rates update as you change it, and the plan's settings are kept with the race.
- [x] Faster meals: the same meal as the day before in one tap, saved meals (foods kept together under a name, added in one go), and several foods picked at once with their servings.

## Phase 6: Public release

- [x] Install, upgrade, backup and reverse-proxy documentation: Synology step by step, and any Linux machine with Docker Compose behind Caddy or nginx (docs/DEPLOYMENT.md).
- [x] Onboarding: after setup, welcome steps for units and the time zone, a few facts (birth date, height, max heart rate, today's weight), a body-weight goal, and where data comes from (Settings for Garmin, two-factor sign-in and restoring an export; Activities for importing files). Each step is saved as it's left, and any can be skipped.
- [x] Multi-user accounts: the owner invites people by link, makes password-reset links, turns accounts off and deletes them. Everyone but the owner is limited to public addresses for the coach and notifications unless the owner allows the home network. A test tries every endpoint with another account's records.
- [ ] OIDC single sign-on.
- [x] Measurements from another app's CSV file or spreadsheet, with column mapping (Settings → Your data): the date and time columns, how dates are written, and each column's metric and unit, guessed from the column names; checked first, and the same file imported twice changes nothing.
- [x] The same for activities: type (with each kind in the file matched to an activity type), title, duration, moving time, distance, climb, heart rate, calories, cadence, effort and notes; activities already here from elsewhere are left out.
- [ ] The same for other records (food, sets).
- [ ] A bundled exercise database from a source whose licence allows it.
- [x] Demo data: `openvitae demo` makes a new server's first account and fills it with a few months of made-up runs, rides, workouts with sets, martial arts, body numbers, supplements, meals and goals (`--zip` writes the same as an import file); it goes in through the usual checked import.
- [ ] A public demo mode (read-only, reset each night).
- [x] Licence: the GNU AGPL, version 3 or later, with permission to combine openVitae with Garmin's FIT SDK and terms keeping the name for this project (LICENSE, NOTICE); Settings → About links to the source, as the AGPL suggests for web apps.
- [x] CONTRIBUTING guide, issue and pull request templates, a security policy, a changelog, and the year.month versioning and the migration policy (docs/VERSIONING.md), with `scripts/set-version.sh`, a CI check that a release tag matches the version, and a test that migrations form one line.
- [ ] The first release (2027.1.0, if it's out in January).
- [ ] Security review: a first pass is done (automated scans, request and .zip size limits; see Architecture §9); a review by a person is still to come.

## Later and ideas

- Native app wrappers (Capacitor) for Apple Health or Health Connect.
- More device sources (Coros, Polar, Suunto) through FIT import or connectors.
- An importer for Garmin's full account data export.
- Progress photos; blood work and lab panels.
- Route library (GPX) and trail notes.
- Home Assistant integration.

## Decisions

| Decision | Status |
|---|---|
| Python/FastAPI backend, SQLite, single container | Decided |
| React + TypeScript PWA rather than native apps (a native wrapper remains possible) | Decided |
| Garmin data via direct Garmin Connect sync and FIT import | Decided |
| Syncing through third-party aggregators (e.g. intervals.icu) | Not planned |
| Python-only UI frameworks (Streamlit, Dash, NiceGUI) | Rejected: no offline use, poor for mobile logging |
| Single-user UI until Phase 6, multi-user schema from the start | Done: multi-user in Phase 6 |
| Data portability: everything exports to CSV and imports back from the same files | Decided |
| Licence: GNU AGPL 3.0 or later, so changed versions stay open, including ones run as a service | Decided |
