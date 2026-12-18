# Security

## No authentication

The API and web app have no login and no roles. Anyone who can reach them can read and change everything. Run
BackPlane on a private network, or behind your own access control (a reverse proxy with SSO, a VPN). By default the
server listens on `127.0.0.1` only; the Docker image listens on all addresses inside the container, and
`compose.yaml` publishes its port on `127.0.0.1` only. See [deployment.md](deployment.md).

## Secrets

- **What counts as a secret:** device password hashes, SNMP secrets and transceiver unlock codes.
- **Storage:** they're encrypted in the `secrets` table with the key in `BACKPLANE_SECRET_KEY_FILE`
  (`backend/src/secrets/`). Each secret records the fingerprint of its key; on start, the app warns if the key file
  is missing or doesn't match.
- **Through the API:** the API says whether a secret is set, never its value.
- **In documents:** stored documents hold placeholders; secrets are filled in only in the download.
- **In the change log:** a secret is logged by name, never by value.
