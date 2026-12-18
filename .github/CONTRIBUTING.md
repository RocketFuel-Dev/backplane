# Contributing to BackPlane

Thanks for helping improve BackPlane. You can contribute by reporting a bug, requesting a feature, or proposing a
change in a pull request. Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md).

## Keep it public-safe

Issues, pull requests and their attachments are public. Never paste or attach:

- a database, a database backup, a secrets key file or a `.env` file;
- keys, tokens, passwords, password hashes, SNMP secrets or unlock codes;
- customer, contact or network-topology data;
- unredacted screenshots, logs or generated documents (configs, runbooks, LOAs).

Use the smallest relevant excerpt and made-up values that keep the structure: `switch.example.invalid`,
`192.0.2.10`, `SITE-DEMO-01`, `person@example.invalid`, `TOKEN_REDACTED`. Crop screenshots to the part that matters.

## Issues

Search the documentation and the open and closed issues first. Then open an issue with the
[bug report](ISSUE_TEMPLATE/bug_report.yml) or [feature request](ISSUE_TEMPLATE/feature_request.yml) form, one
problem or request per issue, with a title someone could find by searching.

- **A bug report** says what you were doing, what happened and what you expected, and how to make it happen again
  with made-up data. If you can't reproduce it reliably, say so and describe what you saw. You don't need to find
  the cause; "unknown" is a fine answer for a version you can't tell.
- **A feature request** describes the problem and who has it, and what you'd like to be able to do. It doesn't need
  a design. Saying what's out of scope, and how you'd know it's done, helps.

## Pull requests

For anything bigger than a small fix, open an issue first so the approach can be agreed before you write the code.

1. **Set up** as in the [development guide](../docs/development.md): Node 24.22 or later, `npm ci` in `backplane/`,
   then `scripts/dev.sh start`. The [architecture](../docs/architecture.md) page explains where things live.
2. **Branch** from `main` and keep the change to one subject. Unrelated fixes go in their own pull request.
3. **Follow the code around you.** There's no formatter or linter: TypeScript in strict mode, two-space indents,
   single quotes, and comments that say why rather than what. The project's own conventions are in the
   [development guide](../docs/development.md#conventions); in short:
   - a database change is a new migration at the end of the numbered chain in
     `backplane/backend/src/canonical/store.ts`;
   - a screen's action is one service function, and reads go through `views/`;
   - generated documents never store secrets.
4. **Test it.** Add or update tests next to the code (`backplane/backend/tests/` with Node's test runner, Vitest next
   to the frontend components), with made-up data built through the services.
5. **Update the docs** that the change affects, in `docs/` or a module README.
6. **Run `scripts/dev.sh check`** in `backplane/` and make sure it passes: backend typecheck, tests and build, then
   frontend tests and build. CI runs the same check on every pull request, and builds and starts the Docker image.
7. **Commit** with short messages in the form `type: what changed`, for example
   `fix: the fiber form shows why a step can't continue`. The types in use are `feat`, `fix`, `docs`, `refactor`,
   `test` and `chore`; an optional scope goes in brackets, `feat(patch matrix): …`.
8. **Open the pull request** against `main`. Say what it changes and why, link the issue, and say how you checked
   it. Include screenshots for visible changes, made up or redacted as above.

By contributing, you agree that your contribution is licensed under the project's [MIT license](../LICENSE).

## After you submit

A maintainer reviews issues and pull requests and may ask questions before deciding what to do. There's no promised
response time, and an issue being open doesn't mean it's planned.
