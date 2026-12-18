# Deployment

In production BackPlane is one Node process: it serves the API and the web app on the same port, and keeps all its
data in two files, the SQLite database and the key that encrypts stored secrets. There's no separate frontend server
and no script to run around it.

> **There is no login.** Anyone who can reach the port can read and change everything. Keep it on `127.0.0.1` or a
> private network, and put your own access control in front (a reverse proxy with SSO, a VPN). See
> [security.md](security.md) and [Reaching it](#reaching-it).

## With Docker

You need Docker Engine with the Compose plugin, and a copy of the repository on the server
(`git clone https://github.com/RocketFuel-Dev/backplane.git`; `git pull` to upgrade). From `backplane/`:

```sh
docker compose up -d          # builds the image, serves http://127.0.0.1:3001
docker ps                     # "(healthy)" about 30 seconds after it starts
```

or without Compose:

```sh
docker build -t backplane .
docker run -d --name backplane --stop-timeout 75 -p 127.0.0.1:3001:3001 -v backplane-data:/data backplane
```

- **Data:** the database and the key are in the `/data` volume. Compose names it after its folder,
  `backplane_backplane-data`; the `docker run` line above names it `backplane-data`. The first start creates both
  files.
- **The image** holds the built app and Chromium's headless shell for PDFs. It runs as the `node` user. With a bind
  mount instead of a volume, the folder must be writable by that user (uid 1000).
- **Stopping:** the app finishes its requests and closes the PDF browser, which can take up to a minute. Compose's
  `stop_grace_period` and the `--stop-timeout` above give it 75 seconds before Docker kills it.
- **Settings:** the [environment variables](configuration.md) can be passed with `-e` or Compose's `environment:`;
  the image already sets the database, key, host and port.
- **Health:** the image's healthcheck calls `/health`.
- **Keep the `127.0.0.1:` in the published port.** Docker publishes ports around the host's own firewall (ufw,
  nftables rules), so `3001:3001` would open the app to anyone who can reach the server, unless a firewall outside it
  (the cloud provider's) blocks the port.
- **Reboots:** `restart: unless-stopped` brings it back when Docker starts, and Docker's Debian packages start it at
  boot.

## Without Docker

Requirements: Node.js 24.22 or later, and Chromium's system libraries and fonts for PDFs (see the
[main README](../README.md#quick-start)). From `backplane/`:

```sh
npm ci
npm --workspace backend run playwright:install   # the Chromium headless shell used for PDFs
cp .env.example .env                              # then edit it
npm run build
npm start                                         # http://127.0.0.1:3001
```

`npm start` reads `backplane/.env` ([`.env.example`](../backplane/.env.example) lists the settings). Variables set in
the environment take precedence over the file. Run it under whatever keeps your services running (systemd, a process
manager); it stops cleanly on `SIGTERM`.

## Reaching it

The app listens on `127.0.0.1:3001` on the server. Ways to reach it, from the simplest:

- **An SSH tunnel.** `ssh -N -L 3001:127.0.0.1:3001 <user>@<server>`, then open http://127.0.0.1:3001. Only port 22
  needs to be open, and only to the addresses you connect from.
- **A VPN** (Tailscale, WireGuard): publish the port on the server's VPN address instead of `127.0.0.1` in
  `compose.yaml`, and allow it only on the VPN interface.
- **A reverse proxy with SSO**, for a team in browsers. The proxy terminates TLS, makes users sign in (with your
  identity provider, for example through oauth2-proxy), and forwards to `http://127.0.0.1:3001`. What it needs to know
  about the app:
  - It must authenticate every path, `/api/*` included. `/health` reveals only that the app is up, if a monitor needs
    it unauthenticated.
  - Serve the app at the root of its own hostname (`https://backplane.example.com/`): it can't run under a sub-path.
  - The app trusts the `X-Forwarded-*` headers, so nothing but the proxy may reach its port.
  - Requests are plain HTTP (no WebSockets or server-sent events), with JSON bodies of up to 10 MB.
  - The app doesn't read who signed in: its change log records what changed, not who changed it. Keep the proxy's
    access log if you need that.

## On a small server

Measured on a VM with 1 GB of RAM and 2 vCPUs (Debian 13, Docker 29):

| | |
|---|---|
| The app, idle | under 100 MB |
| A 21-page installation runbook PDF | about 3 seconds |
| `docker compose up -d` (first build) | about 2 minutes |
| Swap in use at the peak, first build | about 320 MB |
| Swap in use at the peak, rebuilding while the app runs (an upgrade) | about 550 MB |
| The image | 1.3 GB |
| The build cache after two full builds | 2.9 GB, 1.3 GB after `docker builder prune -f` |

Running the app fits in 1 GB; building the image doesn't. On a 1 GB server add a 2 GB swap file before the first
build, or use 2 GB of RAM:

```sh
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

The build cache grows with every upgrade: clear it with `docker builder prune -f` (see [Upgrades](#upgrades)).

To keep builds off the server, build the image elsewhere (CI, a workstation) for the server's platform
(`docker build --platform linux/amd64 -t <registry>/backplane:<version> .`), push it to a registry (GHCR, ECR), and on
the server, in `compose.yaml`, remove `build: .` and set `image:` to that name, then run `docker compose pull && docker
compose up -d`. The server then needs neither the build memory nor the repository, only access to the registry.

## Example: AWS Lightsail

A Lightsail instance (a VM) with the 1 GB plan and a swap file runs BackPlane. Lightsail's container service and App
Runner don't fit: they have no persistent volume, so the database and the key would be lost on every redeploy. SQLite
over EFS (NFS) has file-locking problems, which rules out ECS Fargate with EFS.

With the AWS CLI v2, signed in (`aws sso login`), in your region:

```sh
R="--region eu-central-1"
ssh-keygen -t ed25519 -f ~/.ssh/backplane -C backplane
aws lightsail import-key-pair $R --key-pair-name backplane-key --public-key-base64 "$(cat ~/.ssh/backplane.pub)"
aws lightsail create-instances $R --instance-names backplane --availability-zone eu-central-1a \
  --blueprint-id debian_13 --bundle-id micro_3_0 --key-pair-name backplane-key
aws lightsail allocate-static-ip $R --static-ip-name backplane-ip
aws lightsail attach-static-ip $R --static-ip-name backplane-ip --instance-name backplane
# The firewall: SSH only, from your address only. This replaces the whole list (port 80 and browser SSH included).
aws lightsail put-instance-public-ports $R --instance-name backplane \
  --port-infos 'fromPort=22,toPort=22,protocol=tcp,cidrs=<your-ip>/32,ipv6Cidrs=[],cidrListAliases=[]'
aws lightsail enable-add-on $R --resource-name backplane \
  --add-on-request 'addOnType=AutoSnapshot,autoSnapshotAddOnRequest={snapshotTimeOfDay=03:00}'
```

- **Names** are unique across Lightsail's resource types in a region: a key pair and an instance can't share one.
- **Plans:** `aws lightsail get-bundles` lists them with their prices. `micro_3_0` is 1 GB, `small_3_0` 2 GB (no swap
  needed). The `_ipv6_` plans are cheaper, with no public IPv4 address: every network you connect from needs IPv6,
  unless you come in through a VPN. New Lightsail users get some plans free for the first months; see the Lightsail
  pricing page.
- **The static IP** is free while it's attached to an instance.

On the server (`ssh -i ~/.ssh/backplane admin@<static-ip>`; Debian's user is `admin`): add the swap file
([above](#on-a-small-server)), install Docker Engine and the Compose plugin from Docker's apt repository
([Install Docker Engine on Debian](https://docs.docker.com/engine/install/debian/)), and add yourself to the `docker`
group (`sudo usermod -aG docker admin`, then log in again). Install `git`, and `sqlite3` to check backups. Then clone
the repository and start it as in [With Docker](#with-docker).

## Backups

Back up the database and the key together. Without the key, the stored secrets (device passwords, SNMP secrets,
unlock codes) can't be read; everything else still can. The database uses SQLite's rollback journal, so
`backplane.sqlite` and `secret.key` are the only files to copy.

While the app runs, SQLite's online backup makes a consistent copy. The image has no `sqlite3`, so this uses Node's
built-in SQLite, the one the app uses. From `backplane/`:

```sh
C=$(docker compose ps -q backplane)
B=~/backups/$(date -u +%Y%m%dT%H%M%SZ)
mkdir -p -m 700 "$B"
docker exec "$C" node -e "const s = require('node:sqlite'); s.backup(new s.DatabaseSync('/data/backplane.sqlite', { readOnly: true }), '/tmp/backup.sqlite')"
docker cp "$C":/tmp/backup.sqlite "$B/backplane.sqlite"
docker cp "$C":/data/secret.key "$B/secret.key"
docker exec "$C" rm /tmp/backup.sqlite
ls "$B"                                                      # backplane.sqlite and secret.key
sqlite3 "$B/backplane.sqlite" 'PRAGMA integrity_check; SELECT count(*) FROM sites'   # "ok", then the number of sites
```

Check the last two lines: both files are there, and the copy has your sites (an empty database passes
`integrity_check` too).

With `sqlite3` on the server, the volume's folder works too (it needs root):
`sudo sqlite3 -readonly "$(docker volume inspect backplane_backplane-data --format '{{.Mountpoint}}')/backplane.sqlite" ".backup copy.sqlite"`.

Without Docker, back up the files that `BACKPLANE_DB_PATH` and `BACKPLANE_SECRET_KEY_FILE` point to in
`backplane/.env`. Their paths are relative to `backplane/backend/`, so run this from there:

```sh
source ../.env
B=~/backups/$(date -u +%Y%m%dT%H%M%SZ)
mkdir -p -m 700 "$B"
sqlite3 -readonly "$BACKPLANE_DB_PATH" ".backup $B/backplane.sqlite"
cp "$BACKPLANE_SECRET_KEY_FILE" "$B/secret.key"
sqlite3 "$B/backplane.sqlite" 'PRAGMA integrity_check; SELECT count(*) FROM sites'   # "ok", then the number of sites
```

`-readonly` makes a wrong path fail instead of quietly creating an empty database to back up. Check that the last
line shows your sites: an empty database passes `integrity_check` too.

Copy the backups off the server: they hold the key.

**To restore**, first back up the current data as above: that's the way back if the restore goes wrong. Then check
the backup to restore and copy both files into the volume, owned by the `node` user:

```sh
B=~/backups/20261218T120000Z                                 # the backup to restore
ls "$B"                                                      # backplane.sqlite and secret.key
sqlite3 -readonly "$B/backplane.sqlite" 'SELECT count(*) FROM sites'   # the number of sites
docker compose down
docker run --rm -u 0 -v backplane_backplane-data:/data -v "$B":/in:ro --entrypoint sh backplane -c '
  test -s /in/backplane.sqlite && test -s /in/secret.key &&
  rm -f /data/backplane.sqlite-journal && cp /in/backplane.sqlite /in/secret.key /data/ &&
  chown node:node /data/* && chmod 600 /data/*' && docker compose up -d
```

If either file is missing, nothing is copied and the app stays stopped; `docker compose up -d` starts it again on the
current data. The journal is removed so SQLite doesn't apply the old database's unfinished changes to the restored
one. On start, the app's log (`docker compose logs backplane`) warns if the stored secrets don't match the key.

**Disk snapshots** (Lightsail's automatic snapshots, a cloud provider's volume snapshots) capture the whole server
at one moment, as if it had lost power. SQLite recovers from that, so a snapshot is a good way to rebuild the server.
It's not a substitute for the online backup: it stays in the same account and region as the server, restores the
whole disk rather than the data, and Lightsail keeps only the last seven. Keep the online backup, off the server, as
the backup of the data.

## Upgrades

Back up first: the database is migrated on start, migrations only go forward, and a database newer than the app is
refused, so going back to the previous version needs the backup. Then, from `backplane/`:

```sh
git pull
docker compose up -d --build      # builds while the old version runs, then replaces it
docker builder prune -f           # drops the build cache the new image doesn't use
```

The app is down for a few seconds while the container is replaced. The data volume and the key are kept.
