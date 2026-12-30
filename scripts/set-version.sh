#!/usr/bin/env bash
# Set openVitae's version everywhere it's written: the server's package (which Settings → About
# shows) and the web app's. Usage: scripts/set-version.sh 0.5.0   (or 0.6.0.dev0 between releases)
set -euo pipefail

version="${1:-}"
if [[ ! "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+(\.dev[0-9]+)?$ ]]; then
  echo "Usage: $0 MAJOR.MINOR.PATCH[.devN]" >&2
  exit 1
fi
root="$(cd "$(dirname "$0")/.." && pwd)"

# The web app's package.json wants semver: 0.6.0.dev0 is written 0.6.0-dev.0 there.
npm_version="${version/.dev/-dev.}"

sed -i.bak -E "s/^version = \"[^\"]+\"/version = \"$version\"/" "$root/backend/pyproject.toml"
sed -i.bak -E "s/^  \"version\": \"[^\"]+\"/  \"version\": \"$npm_version\"/" "$root/frontend/package.json"
rm "$root/backend/pyproject.toml.bak" "$root/frontend/package.json.bak"
(cd "$root/backend" && uv lock --quiet)

echo "openVitae is now $version (web app: $npm_version)."
