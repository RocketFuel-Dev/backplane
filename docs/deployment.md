# Deployment

In production BackPlane is one Node process: it serves the API and the web app on the same port, and keeps all its
data in two files, the SQLite database and the key that encrypts stored secrets. There's no separate frontend server
and no script to run around it.

> **There is no login.** Anyone who can reach the port can read and change everything. Keep it on `127.0.0.1` or a
> private network, and put your own access control in front (a reverse proxy with SSO, a VPN). See
> [security.md](security.md).

## With Docker

From `backplane/`:

```sh
docker compose up -d          # builds the image, serves http://127.0.0.1:3001
```

or without Compose:

```sh
docker build -t backplane .
docker run -d --name backplane -p 127.0.0.1:3001:3001 -v backplane-data:/data backplane
```

- **Data:** the database and the key are in the `/data` volume (`backplane-data`). The first start creates both.
- **The image** holds the built app and Chromium's headless shell for PDFs. It runs as the `node` user. With a bind
  mount instead of a volume, the folder must be writable by that user (uid 1000).
- **Settings:** the [environment variables](configuration.md) can be passed with `-e` or Compose's `environment:`;
  the image already sets the database, key, host and port.
- **Health:** the image's healthcheck calls `/health`.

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

## The LOA logo

LOAs carry a logo in their letterhead. To use your own, set `BACKPLANE_LOA_LOGO` to a PNG, JPEG or SVG file of up
to 1 MB; `none` leaves the logo out, and when it's unset LOAs use the built-in one. The server reads the file when it
starts, and won't start if the file can't be read or isn't one of those formats. With Docker, mount the file
read-only and point the variable at it (the commented lines in `compose.yaml`).

## Backups

Back up the database and the key together, while the server is stopped or with SQLite's online backup
(`sqlite3 backplane.sqlite ".backup copy.sqlite"`). Without the key, the stored secrets (device passwords, SNMP
secrets, unlock codes) can't be read; everything else still can.

## Upgrades

Build the new version and restart. The database is migrated on start; a database newer than the app is refused.
