#!/usr/bin/env bash
# Regenerate the web app's API types from the backend's OpenAPI schema.
# Run after changing any API route or Pydantic model; CI fails if the output is stale.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
schema="$root/frontend/src/api/openapi.json"

(cd "$root/backend" && uv run --quiet openvitae openapi --output "$schema")
(cd "$root/frontend" && pnpm --silent gen:api)
echo "Updated frontend/src/api/schema.d.ts"
