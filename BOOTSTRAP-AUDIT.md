# DFSP template: making a bootstrapped connector work first time

Branch: `fix/dfsp-template-out-of-box` · Date: 2026-12-10 · Scope: **DFSP only** (FXP not started)

## Summary

`create-cc -m dfsp` produced a connector whose CI failed and whose images could not be built or published. The library (`src/`) was fine (builds, 19/19 tests). Every problem was in the copied template, `examples/dfsp/`.

After the fixes, a fresh connector was pushed to GitHub and went through the full path: **PR (Node.js and both Docker builds green) -> merge -> GitHub Release `v1.0.0` -> both images published** (`<name>` and `<name>-cbs-mock`).

## What was broken, and the fix

| Problem seen on a fresh bootstrap | Cause | Fix (in `examples/dfsp/`) |
|---|---|---|
| Docker workflow rejected at startup | No `permissions:` block (shared workflow needs `packages`/`security-events`/`pull-requests: write`) | `.github/workflows/docker.yaml`: add the block |
| Docker job fails on license scan | Shared workflow clones a Mojaloop scanner repo that was removed | `docker.yaml`: `license-scan: false` (until `infitx-org/actions` is fixed) |
| Image scan fails (`--fail-on critical`) | `cbs-mock` base image ships `cross-spawn 7.0.6` and `zlib 1.3.2-r1` (2 Critical) | `cbs-mock/Dockerfile`: `apk upgrade` + swap in `cross-spawn@7.1.2` |
| CI `deprecation` job fails (7 packages) | Old eslint 9, commitlint 19, jest-junit 16, transitive glob/superagent | `package.json`: eslint 10, commitlint 21, jest-junit 17, typescript-eslint 8.74, plus `overrides`; lockfile regenerated. `npm audit`: 46 -> 0 |
| `npm test` fails on a fresh checkout | `config.ts` validates env on import; only the CI script created `.env` | `test/setup-env.js` + `setupFiles` in `jest.config.js` load `.env.example` |
| Container crashes on `docker run --env-file` | Inline `# comments` in `.env.example` become part of the value | Comments moved to their own lines |
| Coverage breaks once `glob` is overridden | istanbul needs the old glob API | `jest.config.js`: `coverageProvider: 'v8'` |
| Duplicate test | `test/unit/connector.test.ts` identical to `test/int/connector.test.ts` | Unit copy removed, `int/` kept |
| Misc | Hard-coded `mtn-ug-core-connector` image name and port 3000; 2 lint warnings; `as`/`FROM` casing, `--production` | `package.json` docker scripts use `<%= projectName %>` and 3003/3004; warnings and Dockerfile fixed |

Also: `bin/create-cc.js` gets `-s/--source <path|git-url>` and `-b/--branch` so the template can be tested before merging, and now exits non-zero on failure. **This one needs an npm release to reach users**; the template fixes do not (they ship on merge to `main`).

## Two traps (found while borrowing overrides from a production connector)

- **Do not override `js-yaml` to `^4`.** `openapi-backend` needs js-yaml 5. The server still starts, but no routes register (`Unknown operationId sendMoney`...).
- **`glob: ^14` override requires `coverageProvider: 'v8'`**, otherwise `jest --coverage` throws "original argument must be of type function".

## Existing connectors

Template files are copied at generation time, so bumping `@mojaloop/core-connector-lib` does **not** apply any of this. Existing connectors must port the changes by hand (everything above except the `js-yaml` override). New connectors get them automatically once this is merged to `main`. Their own code (`src/CBSClient.ts`, `src/config.ts`) is untouched by the fixes.

## Publishing without org admin rights

release-please needs a personal-access-token secret, so it is skipped for non-admins (harmless). Instead: GitHub > Releases > new tag `vX.Y.Z` > Publish. The tag triggers the Docker workflow and pushes both images. (PRs build and scan only; pushes to `main` don't trigger Docker.)

## Not done / follow-ups

- **FXP template:** same fixes needed, plus a stale lockfile (pins lib 3.4.0, `npm ci` fails), `MODE=dfsp` in its `.env.example`, no commitlint config. Its `docker.yaml` has the same missing-permissions bug.
- Report the removed license scanner upstream to `infitx-org/actions`.
- Remaining High findings: `cbs-mock` (from the testing-toolkit base image) and connector final stage installs `git python3 g++ make` it doesn't need; `tar` override is pinned to 7.x but the fix is 8.
- `release` script in `package.json` still uses `standard-version` (conflicts with release-please).
- Node versions disagree: `.nvmrc` 20.11.0, CI 24, Docker `node:lts-alpine` (floating).
- `files` allow-list for `npm pack` (ships `examples/`, docs, 285 KB CHANGELOG).
- Docker builds failed with `ECONNRESET` on the default Docker network locally and passed with `--network=host`: local network issue, not the template.

## How to re-test

From `cc-workspace/`: `node ml-reference-connectors/bin/create-cc.js -m dfsp -n <name> -s ml-reference-connectors`, then `npm ci && npm run build && npm run lint && npm test && npm run test:int && npm run ci-coverage`, build both images, push, open a PR, and check that Node.js and both Docker builds are green.
