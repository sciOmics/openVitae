# Changelog

What changed in each release of openVitae, newest first. Versions are the year and month of the release and a count (`2027.1.0`, then fixes `2027.1.1`); what they promise is in [Versions and upgrades](docs/VERSIONING.md). Anything you have to do when upgrading is at the top of its release, under **Before you upgrade**.

## Unreleased

The first release is being prepared. What it holds so far:

### Logging

- Activities by hand or from recordings (FIT, GPX, TCX, and .zip exports), matched with what was logged by hand, with laps, routes drawn without a map service, splits, heart-rate zones, weather and gear.
- Strength workouts from templates (with notes on their exercises, such as a cue or a video link), an effort for each set (reps left, RPE, easy/moderate/hard or none, chosen for each exercise) and a suggestion for next time, a rest timer with its length (or none) for each exercise, a pause; routines followed step by step; sets from a watch's recording.
- Body measurements (choose the ones you track; a new account starts with body weight and what a watch brings in), supplements with barcodes, symptoms and a journal, fuel for long sessions.
- Food: foods, recipes, saved meals, barcodes (Open Food Facts, scanned from the top of Add food, on Food or Home) and USDA search, the same as yesterday, several foods at once, meal photos, and an energy balance against the weight trend.
- Martial arts: techniques, class plans, systems (chains of techniques from a position, each step with what leads to it, drilled and counted), bag workouts (timed rounds and rest with techniques called out aloud, at random or in order, at a pace you choose), rounds, sparring and drilling time, belts with stripes.

### Planning and insights

- A plan with a weekly schedule and template rotation (the next template suggested on Workouts and Home only if you turn that on), races with fuel plans and a week-by-week build-up, goals and milestones.
- Ready to train? on Home: go, easy or rest, from recovery and load, with a suggestion to move a hard session. Heavy legs before a key run are flagged in the plan.
- Training load and its ratio, recovery against your normal range, running (race predictions, distance, zones, efficiency), strength trends, records, a weekly report and charts of anything against anything.

### Connections

- Garmin Connect: activities, daily numbers (sleep, HRV, resting heart rate, Body Battery and more, each of which can be left out), shoes, strength sets, training status and race predictions.
- A coach with the language model you choose (local or hosted), which only sees what you allow and asks first if you say so: questions, notes and photos into records, plan drafts, workouts drafted from your exercise library (started at once or kept as a template) and a weekly review.
- Notifications through the app itself, ntfy or Apprise; access tokens for scripts and assistants over MCP.

### Running it

- One Docker container for Synology and other hosts, nightly backups, an installable app that works offline at the gym, two-factor sign-in.
- Times typed in separate hour, minute and second boxes, for phones' number keypads, which have no colon.
- A new account starts small, with running insights, food and goals among the optional screens; the rest are a switch away in Settings → Screens.
- More than one person on a server: invites, password-reset links, turning accounts off; everyone's data is their own.
- A disclaimer and terms of use (not medical advice, no warranty), agreed to once by each account: when it's made, or at the next visit for accounts made before.
- Export everything, and import an export, a training spreadsheet, or another app's CSV.
