# Contributing to openVitae

Thanks for wanting to help. openVitae is a private, self-hosted alternative to the big health and fitness platforms: your training and health data stays on your own server. Contributions that keep it that way are very welcome: bug reports, fixes, features, tests and documentation.

Please read the [code of conduct](#how-we-work-together) below, and never put personal data (yours or anyone's) in an issue, a test or a commit.

## Reporting a bug or asking for a feature

- **Bugs:** open an issue with the **Bug report** form. Say which version you run (**Settings → About**), how it's installed, and the steps that show the problem. Logs help, but read them first: remove names, places and anything health-related.
- **Ideas:** open an issue with the **Feature idea** form. Start from what you're trying to do rather than the solution; there may be a way already, or a better fit.
- **Security problems:** don't open an issue. See [SECURITY.md](SECURITY.md).

For anything bigger than a small fix, open an issue first so we can agree on the approach before you spend time on it.

## Setting up

You need [uv](https://docs.astral.sh/uv/), Node.js 22.22+ with pnpm, and optionally Docker. The [README](README.md#development) has the commands to run the server and the web app, and the table of everyday tasks (tests, lint, API types, migrations, demo data, screenshots).

On a synced folder (Synology Drive, Dropbox, iCloud), `node_modules` may lose its symlinks; if `pnpm` tools stop resolving, run `pnpm install` again, or keep the clone outside the synced folder.

## Making a change

1. **Branch** from `develop`: `feature/short-name` or `fix/short-name`. `develop` collects finished work; `main` is what's released and what the `main` image is built from.
2. **Keep it focused.** One change per pull request, with tests. Unrelated tidying goes in its own.
3. **Test it.** Every change comes with tests at the level that shows it works:
   - backend: `cd backend && uv run pytest && uv run ruff check . && uv run ruff format --check .`
   - frontend: `cd frontend && pnpm lint && pnpm test && pnpm build`
   - end to end, for anything a person clicks through: `cd frontend && pnpm e2e` (phone-sized Chromium and WebKit)
4. **Keep the generated API types in step:** after changing the API, run `scripts/gen-api.sh` and commit the result. CI checks it.
5. **Document it.** A change people will notice updates the [user guide](docs/guide/README.md) (and its screenshots, if the screen changed), and adds a line under **Unreleased** in the [changelog](CHANGELOG.md). Deployment changes go in [DEPLOYMENT](docs/DEPLOYMENT.md); design decisions in [ARCHITECTURE](docs/ARCHITECTURE.md).
6. **Open a pull request into `develop`** and fill in its checklist. CI runs the same checks as above.

### Writing for people

The app and the guide speak to someone who trains, not to a developer: plain words, short sentences, the thing they see on screen in **bold**. Say what something does for them, and what happens to their data. Error messages say what to do next.

### Privacy and security rules

These hold for every change:

- **Nothing leaves the server unless the person set it up.** No telemetry, no analytics, no fonts or scripts from other servers. A new outside service is opt-in, says what it sends, and sends no more than it needs.
- **One person's data is theirs alone.** Every query is scoped to the signed-in user; records named in a request are checked to be theirs (`get_owned`). `backend/tests/test_isolation.py` tries every endpoint with another account's records, so a new endpoint is covered by default; keep it passing, and add the body it needs to `BODIES` there if it takes one.
- **Requests to addresses a person typed** go through `openvitae.outgoing`, which keeps people other than the owner off the server's own network.
- **Secrets are encrypted** with the server key (`openvitae.crypto`) and never logged or returned.
- **No real personal data in tests or fixtures.** Use made-up data (`openvitae demo` has plenty).

## Database changes

openVitae upgrades people's databases by itself when a new version starts (see [Versions and upgrades](docs/VERSIONING.md)), so database changes follow a few rules:

1. **Every model change comes with a migration:** `cd backend && uv run openvitae makemigrations -m "describe the change"`. Read what it generated; SQLite needs batch operations for most column changes, which Alembic writes for you, but check them. A test fails if the models and the migrations disagree.
2. **Migrations form one line.** If yours and another branch's both follow the same revision, regenerate yours on top after merging; a test checks there's a single head.
3. **A migration that's on `main` is never edited or removed.** People have already run it. Fix a mistake with a new migration.
4. **Keep data.** A new column has a default (`server_default`) that's right for existing rows, or the migration fills it in. Renaming or splitting data moves it, never drops it. Add a test in `tests/test_database.py` that upgrades a database holding rows and checks they survived, as the existing ones do.
5. **Upgrades go forward only.** Write the `downgrade()` Alembic generates, but going back is done by restoring the pre-migration backup, which is what the docs tell people.
6. **The export format** (`services/portability.py`) changes with the models: a new field gets a column in the export and is read back on import, and an export from an earlier version must still import. If that can't hold, raise `FORMAT_VERSION` and handle the older format.

## Versions and releases

Versions are the release's year and month and a count, such as `2027.1.0` for January 2027's release and `2027.1.1` for a fix to it; what they promise is in [Versions and upgrades](docs/VERSIONING.md). Years are written in full and months without a leading zero (`2027.1.0`, never `27.01.0`): version tags and the web app's package.json don't allow leading zeros. The maintainer makes releases:

1. Merge `develop` into `main` (by pull request), with the changelog's **Unreleased** section complete.
2. On `main`: `scripts/set-version.sh 2027.3.0` (this month), move **Unreleased** under a heading for `2027.3.0` with today's date, commit, and tag it: `git tag -a v2027.3.0 -m "openVitae 2027.3.0"`, then push the commit and the tag.
3. CI checks that the tag matches the version, runs everything, and publishes the images `2027.3.0`, `2027.3` and `latest`.
4. Write the GitHub release from the changelog's section, with anything people must do at the top.
5. Back on `develop`, mark it as work toward the next release: `scripts/set-version.sh 2027.4.0.dev0` (next month's; the release takes the month it actually comes out).

A fix to a release (`2027.3.1`) is made on a branch from its tag, merged into `main` and `develop`, and released the same way, keeping the release's month even if it comes out later.

A change people must act on when they upgrade (a setting renamed, a feature removed) is announced under **Before you upgrade** in a release's changelog at least two months before it's made, and the old way keeps working until then.

## Licence

openVitae is under the [GNU AGPL, version 3 or later](LICENSE). By contributing, you agree that your contribution is shared under the same licence. Keep the copyright and licence notices; code from elsewhere must come under a compatible licence, with its notice added to [NOTICE](NOTICE).

## How we work together

Be kind, assume good intent, and keep discussion about the work. Health is personal: don't ask people about their own data, and don't share anyone's. Harassment or discrimination of any kind isn't welcome; the maintainer may remove comments, issues or contributors that cross that line. To raise a concern privately, use the contact in [SECURITY.md](SECURITY.md).
