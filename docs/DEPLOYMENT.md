# Deploying on a Synology NAS

This guide runs openVitae in Container Manager behind DSM's reverse proxy, at an HTTPS address such as `https://fitness.example.com`. Other Docker hosts work the same way: run the container from [`docker-compose.yml`](../docker-compose.yml) and put any HTTPS reverse proxy in front of it ([on other Docker hosts](#on-other-docker-hosts) has examples). Sections 5 onwards apply everywhere.

## Before you start

- DSM 7.2 or later with Container Manager installed.
- A hostname for the app that points to your NAS (for example a subdomain of your own domain), and a TLS certificate that covers it (Control Panel → Security → Certificate). The web app can only be installed on phones over HTTPS.
- SSH access to the NAS for a few one-off commands (Control Panel → Terminal & SNMP).

## 1. Make the image available

CI publishes `ghcr.io/sciomics/openvitae` for both Intel/AMD and ARM NAS models. If the package is private, sign the NAS in to the GitHub container registry once. Use a GitHub personal access token with the `read:packages` scope as the password:

```sh
sudo docker login ghcr.io -u <github-username>
```

Alternatively, make the package public in its GitHub package settings. The image contains no personal data.

**Without the registry,** build the image on any computer with Docker and import it as a file. Build it for the NAS's processor: `linux/amd64` for Intel/AMD models (most "+" models), `linux/arm64` for ARM ones.

```sh
docker buildx build --platform linux/amd64 -t openvitae:local --load .
docker save openvitae:local | gzip > openvitae.tar.gz
```

In Container Manager → Image → Add → Add from file, choose `openvitae.tar.gz`, then use `image: openvitae:local` in the compose file below.

## 2. Create the folder and find your user IDs

1. In File Station, create the folder `docker/openvitae`, i.e. `/volume1/docker/openvitae`.
2. Over SSH, find the user and group IDs that should own the data:

   ```sh
   id <your-dsm-username>   # e.g. uid=1026(you) gid=100(users)
   ```

## 3. Create the Container Manager project

In Container Manager → Project → Create:

- **Project name:** `openvitae`
- **Path:** `/volume1/docker/openvitae`
- **Source:** create a `docker-compose.yml` and paste in the one from this repository.

Then edit three values:

- `TZ`: your time zone.
- `PUID` and `PGID`: the IDs from step 2.
- The port: keep `127.0.0.1:8240:8000` unless 8240 is already in use on the NAS.

Finish the wizard, and Container Manager pulls the image and starts the container. Your data lives in `/volume1/docker/openvitae/data`.

The compose file also limits what the container may do (`security_opt` and `cap_drop`): it keeps only what it needs to start. If you set the project up before these lines were added, paste them into your `docker-compose.yml` (Project → openvitae → YAML configurations), then build the project again.

## 4. Add a reverse-proxy rule

In Control Panel → Login Portal → Advanced → Reverse Proxy → Create:

| Setting | Value |
|---|---|
| Source protocol | HTTPS |
| Source hostname | `fitness.example.com` |
| Source port | 443 |
| Enable HSTS | on |
| Destination protocol | HTTP |
| Destination hostname | `localhost` |
| Destination port | `8240` |

Then, in Control Panel → Security → Certificate → Settings, assign your certificate to the new entry.

The container port is published on `127.0.0.1` only, so the app can be reached only through this rule and is always served over HTTPS.

## 5. First run

1. Open `https://fitness.example.com` and create the owner account. The first field asks for a setup code, so nobody who finds the server before you can claim it: the container writes it to its log when it starts (Container Manager → Container → openvitae → Log, or `docker logs openvitae`), as "First-run setup: in a browser, enter this setup code: …". A restart makes a new one. After that, registration is closed. A few welcome steps follow (units, a few facts about you, a goal, where your data comes from); each can be skipped and changed later.
2. Go to Settings → Sign-in and security and turn on two-factor sign-in, especially if the address is reachable from the internet. Save the recovery codes it shows you.
3. The [user guide](guide/README.md) walks through the rest.

## 6. Install the app on your phone

- **iPhone:** open the address in Safari → Share → Add to Home Screen.
- **Android, including GrapheneOS (Vanadium):** open the address → ⋮ menu → Add to Home screen (or Install app).

## 7. Scripts and phone shortcuts (optional)

To log a weigh-in from an iPhone shortcut or fetch your data from a script, make a token in Settings → Sign-in and security → Access tokens. It's shown once; keep it like a password. Make it read only unless it needs to change things. Send it in a header:

```sh
curl -H "Authorization: Bearer ovt_…" https://fitness.example.com/api/v1/measurements/summary
curl -X POST -H "Authorization: Bearer ovt_…" -H "Content-Type: application/json" \
  -d '[{"metric": "body_weight", "value": 72.3, "date": "2026-10-09"}]' \
  https://fitness.example.com/api/v1/measurements
```

In the Shortcuts app, use "Get contents of URL" with the same header. The API is described at `/api/openapi.json` on your server; with `OPENVITAE_API_DOCS_ENABLED=true` you can also browse it at `/api/docs`.

Assistants that speak MCP (the Model Context Protocol), such as Claude, can read your data through `https://fitness.example.com/mcp` with an assistant token (Settings → Sign-in and security → Access tokens, **It can: Assistant**), which only reaches the kinds of data you tick for it. In Claude Code, for example:

```sh
claude mcp add --transport http openvitae https://fitness.example.com/mcp \
  --header "Authorization: Bearer ovt_…"
```

The tools only read: the weekly report, activities, training load, recovery, measurements, records, goals, the plan and symptoms.

## 8. Recordings from a watch or app (optional)

FIT, GPX and TCX files can be uploaded under Activities → Import. For many files at once, such as a whole-account export from Garmin Connect (a .zip with zips inside), use the import folder instead:

1. In File Station, open `docker/openvitae/data/import` (it's created on first start).
2. Copy the files or the .zip into it.
3. Within a few minutes each file is imported and moved to `import/imported/`. Files that couldn't be imported go to `import/failed/` with a `.txt` note saying why.

openVitae keeps its own copy of every recording in `data/files`, so the files in `import/imported/` can be deleted once you've checked the activities.

Files in `import` itself go to the owner. Anyone else on the server gets a folder named after their username: `import/alex/`, with its own `imported/` and `failed/`. Create it, and openVitae picks up what's put there for that person. (So no one can be called `imported` or `failed`.)

## 9. Garmin Connect (optional)

In Settings → Garmin Connect, sign in with your Garmin Connect email and password, and the code Garmin sends if you use two-step verification. The password goes to Garmin and isn't stored; openVitae keeps only the sign-in Garmin gives back, in `data/secrets/garmin`. From then on, new activities (as their original FIT files) and daily numbers (resting heart rate, HRV, sleep, steps and more, each of which can be left out) arrive about once an hour, or when you press Sync now. A new link fetches the last 30 days; to fetch more, pick a "fetch history since" day and it's fetched a batch at each sync.

Garmin offers no official access for individuals, so this uses an unofficial library that signs in like Garmin's app. If Garmin changes something and syncing stops, the card says so; files exported from Garmin Connect can still be imported (section 8).

## 10. Coach (optional)

The coach (More → Coach) answers questions by looking things up in your log with a language model you choose in Settings → Coach:

- **On your network:** a NAS can't run a useful model, but another computer can, with Ollama, LM Studio, llama.cpp or vLLM. Pick "OpenAI-compatible" and give its address, e.g. `http://192.168.1.20:11434/v1` for Ollama, and the model's name. Nothing leaves your network.
- **A hosted service:** any OpenAI-compatible service, or Anthropic. What the coach looks up for your questions is sent to that service, so choose what it may look at in the same card.

"Draft" on the Plan page asks the coach for the next weeks' workouts to pick from. "Log a note" on the coach's page lets you write what you did ("bench 3x8 @ 135, 20 min easy bike, weighed 162.4") and check what the model found before anything is saved. With a model that takes images, the camera buttons in Food and Supplements ("Read a label", "Estimate from a photo") send it that one photo, made small first, and nothing else; the photo isn't kept. "Test" checks the connection without sending anything from your log. A local model can take a while to answer; if answers fail after about a minute, raise the reverse-proxy rule's timeouts (section 4: the rule's Advanced settings, read timeout).

## On other Docker hosts

On any Linux machine with Docker and the Compose plugin, in place of sections 1 to 4:

1. Make a folder for the app, e.g. `~/openvitae`, and put [`docker-compose.yml`](../docker-compose.yml) in it.
2. Set `TZ` to your time zone, and `PUID` and `PGID` to the user and group that should own the data (`id -u` and `id -g` for your own account).
3. Start it with `docker compose up -d`. Your data lives in `./data`, next to the compose file.
4. Put an HTTPS reverse proxy in front of `127.0.0.1:8240`, on the same machine. [Caddy](https://caddyserver.com) gets and renews a certificate by itself; its whole configuration is:

   ```
   fitness.example.com {
   	reverse_proxy 127.0.0.1:8240
   }
   ```

   With nginx, and a certificate from certbot or elsewhere:

   ```nginx
   server {
       listen 443 ssl;
       server_name fitness.example.com;
       ssl_certificate     /etc/letsencrypt/live/fitness.example.com/fullchain.pem;
       ssl_certificate_key /etc/letsencrypt/live/fitness.example.com/privkey.pem;
       client_max_body_size 2g;   # uploads of recordings, up to the app's own limit
       proxy_read_timeout 300s;   # a local model can take a while to answer the coach
       location / {
           proxy_pass http://127.0.0.1:8240;
           proxy_set_header Host $host;
           proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
           proxy_set_header X-Forwarded-Proto $scheme;
       }
   }
   ```

   The compose file trusts the client address forwarded from Docker's own networks (`172.16.0.0/12`), which is where a proxy on the same machine connects from. If the proxy runs elsewhere, publish the port on the network and set `OPENVITAE_FORWARDED_ALLOW_IPS` to the proxy's address instead. Never set it to `*` behind a proxy that adds to `X-Forwarded-For`, as nginx does: the first address in it is the client's own claim, so sign-in limits per address could be dodged. If the proxy connects from somewhere not trusted, the log says so once, with its address.

Then carry on from section 5. Updating, backups and the maintenance commands below work the same, from the app's folder and without `sudo` if your user may use Docker; the import folder of section 8 is `./data/import`.

## Updating

The NAS doesn't build openVitae: it pulls the image that GitHub builds each time `main` changes. Wait until that build (the "Docker image" check) has finished, then pull it.

**Without SSH,** use a scheduled task: Control Panel → Task Scheduler → Create → Scheduled Task → User-defined script. Name it "Update openVitae", set **User** to `root`, untick **Enabled** so it only runs when you ask, and under Task Settings → Run command enter:

```sh
cd /volume1/docker/openvitae && docker compose pull && docker compose up -d
```

To update, select the task and press **Run**. Tick "Send run details by email" in its settings if you want to see its output.

**Over SSH:**

```sh
cd /volume1/docker/openvitae
sudo docker compose pull
sudo docker compose up -d
```

On older Container Manager versions, the command is `docker-compose` instead of `docker compose`. Database migrations run automatically at startup. A backup is written to `data/backups` before any schema change.

Which image tag to follow (`latest`, a release such as `2027.1`, or `main`), what each kind of release may change, and how to go back to an earlier version are in [Versions and upgrades](VERSIONING.md). What changed is in the [changelog](../CHANGELOG.md).

## Backups

- Every night at 03:00 (container time zone), a consistent snapshot of the database is written to `data/backups`; the last 14 are kept. To keep them small, they leave out the second-by-second samples of recordings, most of the database's size: after a restore, the server rebuilds them from the original files in `data/files` by itself. The snapshot taken before an upgrade changes the database, and `backup` below, are complete.
- Add `/volume1/docker/openvitae/data` to a Hyper Backup task with client-side encryption enabled, because it contains health data.
- Back up the whole folder, not just the database. `data/files` holds your original activity recordings, which the nightly snapshots don't include. `data/secrets/server.key` decrypts the two-factor secrets stored in the database. A database restored without its key can't check two-factor codes; if that happens, use `disable-2fa` below. `data/secrets/vapid.pem` signs the app's own notifications: restored without it, each device has to turn them on again.
- **To restore:**
  1. Stop the project.
  2. Replace `data/openvitae.db` with a backup file, and delete `openvitae.db-wal` and `openvitae.db-shm` if they exist.
  3. Start the project again. After a nightly backup, the recordings' samples (maps, charts) come back within a few minutes, rebuilt from `data/files`; the log says when.

## Maintenance commands

Run command-line tasks through the entrypoint, so they run as the data owner instead of root:

```sh
sudo docker exec -it openvitae entrypoint.sh openvitae backup
sudo docker exec -it openvitae entrypoint.sh openvitae reset-password <username>
# Someone's failed guesses are holding up sign-in on new devices? This prints a link that lets
# one more phone or browser in (it still needs the password):
sudo docker exec -it openvitae entrypoint.sh openvitae trust-device <username>
# Lost your phone and your recovery codes? This turns two-factor sign-in off:
sudo docker exec -it openvitae entrypoint.sh openvitae disable-2fa <username>
```

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `TZ` | `Etc/UTC` | Time zone (nightly backup time, log timestamps) |
| `PUID` / `PGID` | `1000` / `1000` | Owner of the files in `/data` |
| `OPENVITAE_FORWARDED_ALLOW_IPS` | `127.0.0.1` | Proxy addresses or networks whose `X-Forwarded-*` headers are trusted, comma-separated (the compose file sets `172.16.0.0/12`) |
| `OPENVITAE_COOKIE_SECURE` | `true` | Set to `false` only for plain-HTTP local testing |
| `OPENVITAE_SESSION_IDLE_DAYS` | `30` | Sign out after this many days without use |
| `OPENVITAE_SESSION_MAX_DAYS` | `90` | Sign out after this many days regardless |
| `OPENVITAE_BACKUP_HOUR` | `3` | Hour of the nightly backup |
| `OPENVITAE_BACKUP_KEEP` | `14` | Number of nightly backups to keep |
| `OPENVITAE_SETUP_CODE` | (made at each start) | The code first-run setup asks for, if you'd rather choose it; otherwise it's in the log |
| `OPENVITAE_API_DOCS_ENABLED` | `false` | Serve interactive API docs at `/api/docs`. The page loads Swagger UI from a CDN, so turn it on only while you need it |
| `OPENVITAE_IMPORT_INTERVAL_MINUTES` | `5` | How often the import folder is checked; `0` turns it off |
| `OPENVITAE_GARMIN_SYNC_MINUTES` | `60` | How often linked Garmin Connect accounts are synced; `0` turns it off |
| `OPENVITAE_GARMIN_REQUEST_DELAY_S` | `1.0` | Seconds between requests to Garmin Connect |
| `OPENVITAE_WEATHER_INTERVAL_MINUTES` | `15` | How often weather is looked up (for people who switched it on); `0` turns it off |
| `OPENVITAE_FOOD_LOOKUP_URL` | `https://world.openfoodfacts.org` | Where barcodes are looked up when they aren't among your foods (only the barcode is sent) |
| `OPENVITAE_USDA_URL` | `https://api.nal.usda.gov/fdc/v1` | Where food searches beyond your own foods go (only the search is sent) |
| `OPENVITAE_USDA_API_KEY` | `DEMO_KEY` | A free [FoodData Central key](https://fdc.nal.usda.gov/api-key-signup) raises the demo key's low limits |

## Troubleshooting

- **Sign-in doesn't stick, or you keep returning to the sign-in page:** use the HTTPS address. The session cookie is only sent over HTTPS.
- **The reverse proxy returns 502:** the container isn't running, or the rule's destination port doesn't match the compose file.
- **Permission errors in the container log:** `PUID`/`PGID` don't match the owner of the data folder.
