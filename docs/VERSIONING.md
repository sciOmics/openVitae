# Versions and upgrades

This page says what a version number promises, which image to run, and how upgrades treat your data. Contributors will find the rules a change has to follow in [CONTRIBUTING](../CONTRIBUTING.md).

## Version numbers

A version is the year and month of its release, then a count: **YEAR.MONTH.N**.

- **2027.1.0** is January 2027's release: new features, perhaps database changes (applied by themselves on start, see below) and new settings, always with defaults that keep things working.
- **2027.1.1**, **2027.1.2** are fixes to it, and nothing else: no database changes, no new settings.
- The next release with new features is whenever the next one is ready, named for its month, such as **2027.3.0**. A month with nothing to release has none.

So the version also says how old an install is: one that still says 2027.1 at the end of the year has missed most of it.

The number doesn't say whether an upgrade needs anything from you; every release aims not to. When one does (a setting renamed, a feature removed), its changelog entry starts with **Before you upgrade**, saying what to do. Such changes are announced in an earlier release's notes first, at least two months ahead.

The server's version is shown under **Settings → About**. The `main` image, between releases, shows the next one with `.dev0`, such as `2027.3.0.dev0`. What changed in each release is in the [changelog](../CHANGELOG.md).

## Which image to run

Images are published to `ghcr.io/sciomics/openvitae` for amd64 and arm64:

| Tag | What it is | For |
|---|---|---|
| `2027.1` | That month's release, with its fixes | Fixes arrive; new features wait until you change the tag |
| `2027.1.2` | Exactly that release | Holding still, or going back to a known version |
| `latest` | The newest release | Most people: following releases as they come |
| `main` | Whatever was merged last, before it's released | Trying changes early; it gets the same tests, but less use |

The example `docker-compose.yml` uses `main` while openVitae has no release yet; after the first release it will use `latest`.

## Upgrades

**Your data is upgraded in place, by itself.** When a new version starts, it brings the database up to date before it answers anyone. Before it changes anything, it writes a complete copy of the database to `data/backups/openvitae-pre-migration-<date>-<time>.db`.

**Any release upgrades from any earlier one.** You can skip versions: going from 2027.1 straight to 2027.9 applies every change in between, in order. If that ever has to change (a release that only upgrades from a recent enough one), its notes will say so in **Before you upgrade**, announced months ahead, with the release to go through first.

**Upgrades go forward only.** A newer version's database isn't read by an older one. To go back:

1. Stop the project.
2. Replace `data/openvitae.db` with the pre-migration backup from just before the upgrade, and delete `openvitae.db-wal` and `openvitae.db-shm` if they're there.
3. Change the image tag to the version you were on (for example `2027.1.2`), and start the project.

Anything logged since the upgrade is lost that way, so export it first (**Settings → Your data → Export**) and import it again afterwards if you need it.

**Exports stay readable.** An export from any version imports into the same or any later version. Each export has a format version in its `manifest.json`; a version that can't read an export says so instead of guessing.

**What else is kept stable:**

- Settings in the environment (`OPENVITAE_…`) keep their names and meanings. One that's going away is marked as such in a release's notes, and still works for at least two months after.
- The API at `/api/v1` is made for the app, but scripts and shortcuts use it too: a change that would break a documented use (such as logging a weigh-in with an access token) gets a new path alongside the old, and the old one is announced as going away, as settings are. The same goes for the assistant tools at `/mcp`.
- The data folder's layout (`openvitae.db`, `files`, `secrets`, `backups`, `import`) stays as it is.
