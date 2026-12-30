#!/usr/bin/env bash
# Set openVitae's version everywhere it's written: the server's package (which Settings → About
# shows) and the web app's. Versions are YEAR.MONTH.N (docs/VERSIONING.md).
# Usage: scripts/set-version.sh 2027.3.0   (or 2027.4.0.dev0 between releases)
set -euo pipefail

version="${1:-}"
# A four-digit year, a month without a leading zero (tags and package.json refuse them), a count.
if [[ ! "$version" =~ ^20[0-9]{2}\.([1-9]|1[0-2])\.(0|[1-9][0-9]*)(\.dev[0-9]+)?$ ]]; then
  echo "Usage: $0 YEAR.MONTH.N[.devN], e.g. 2027.3.0 or 2027.4.0.dev0" >&2
  exit 1
fi
root="$(cd "$(dirname "$0")/.." && pwd)"

# The web app's package.json wants semver: 2027.4.0.dev0 is written 2027.4.0-dev.0 there.
npm_version="${version/.dev/-dev.}"

sed -i.bak -E "s/^version = \"[^\"]+\"/version = \"$version\"/" "$root/backend/pyproject.toml"
sed -i.bak -E "s/^  \"version\": \"[^\"]+\"/  \"version\": \"$npm_version\"/" "$root/frontend/package.json"
rm "$root/backend/pyproject.toml.bak" "$root/frontend/package.json.bak"
(cd "$root/backend" && uv lock --quiet)
# The API's schema carries the version too.
"$root/scripts/gen-api.sh" >/dev/null

echo "openVitae is now $version (web app: $npm_version)."
