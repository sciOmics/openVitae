# Versions and upgrades

This page says what a version number promises, which image to run, and how upgrades treat your data. Contributors will find the rules a change has to follow in [CONTRIBUTING](../CONTRIBUTING.md).

## Version numbers

openVitae uses [semantic versioning](https://semver.org): MAJOR.MINOR.PATCH.

- **PATCH** (0.4.1 → 0.4.2): fixes only. No new database changes, no new settings.
- **MINOR** (0.4 → 0.5): new features. May change the database (applied by itself on start, see below) and add settings, always with defaults that keep things working.
- **MAJOR** (1.x → 2.0): something you have to act on, such as a setting renamed, a removed feature, or a minimum version to upgrade from. The release notes say what to do.

Before 1.0, openVitae is still taking shape: a MINOR release may also hold one of those changes you have to act on, and its notes say so at the top. Everything else on this page already holds.

The server's version is shown under **Settings → About**. What changed in each release is in the [changelog](../CHANGELOG.md).

## Which image to run

Images are published to `ghcr.io/sciomics/openvitae` for amd64 and arm64:

| Tag | What it is | For |
|---|---|---|
| `0.4` | The newest release in that line, with its fixes | Most people: fixes arrive, new features wait until you change the tag |
| `0.4.2` | Exactly that release | Holding still, or going back to a known version |
| `latest` | The newest release | Following releases as they come |
| `main` | Whatever was merged last, before it's released | Trying changes early; it gets the same tests, but less use |

The example `docker-compose.yml` uses `main` while openVitae has no release yet; after the first release it will use the newest release's line.

## Upgrades

**Your data is upgraded in place, by itself.** When a new version starts, it brings the database up to date before it answers anyone. Before it changes anything, it writes a complete copy of the database to `data/backups/openvitae-pre-migration-<date>-<time>.db`.

**Any release upgrades from any earlier one.** You can skip versions: going from 0.2 straight to 0.9 applies every change in between, in order. From 1.0 on, a MAJOR release may set a minimum version to upgrade from; its notes will say so, and the release before it will be one that works.

**Upgrades go forward only.** A newer version's database isn't read by an older one. To go back:

1. Stop the project.
2. Replace `data/openvitae.db` with the pre-migration backup from just before the upgrade, and delete `openvitae.db-wal` and `openvitae.db-shm` if they're there.
3. Change the image tag to the version you were on (for example `0.4.1`), and start the project.

Anything logged since the upgrade is lost that way, so export it first (**Settings → Your data → Export**) and import it again afterwards if you need it.

**Exports stay readable.** An export from any version imports into the same or any later version. Each export has a format version in its `manifest.json`; a version that can't read an export says so instead of guessing.

**What else is kept stable:**

- Settings in the environment (`OPENVITAE_…`) keep their names and meanings within a MAJOR version. One that's going away is first marked as such in a release's notes, and still works until the next MAJOR release.
- The API at `/api/v1` is made for the app, but scripts and shortcuts use it too: a change that would break a documented use (such as logging a weigh-in with an access token) waits for a MAJOR release, or gets a new path alongside the old. The same goes for the assistant tools at `/mcp`.
- The data folder's layout (`openvitae.db`, `files`, `secrets`, `backups`, `import`) stays as it is.
