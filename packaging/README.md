# Packaging the `sisaas` CLI

Nothing here is published. These are the manifests a release fills in; the CLI itself is the
`cli/` package, published to npm as `sisaas`.

| File | Channel | Installs |
|---|---|---|
| `homebrew/sisaas.rb` | Homebrew (`brew install sisaas`, from a tap) | the npm tarball, with `std_npm_args`; `depends_on "node"` |
| `scoop/sisaas.json` | Scoop (`scoop install sisaas`, from a bucket) | the same tarball, plus `npm install --omit=dev` and a `sisaas.cmd` shim; `depends: nodejs` |

## Placeholders

Both files carry a version of `0.0.0` and a sha256 that are marked `PLACEHOLDER`. They are not real
until a release replaces them. `scripts/check-distribution.js` requires the marker in the copies kept
in this repo; the tap's and the bucket's copies are the ones that get real values.

## What a release does

1. Bump the versions: the harness in `.claude-plugin/plugin.json` and the root `package.json`, and the
   CLI in `cli/package.json` when it changed. In `CHANGELOG.md`, move everything under `[Unreleased]`
   into a `## [X.Y.Z] - date` section that has a `CLI package version: A.B.C` line. Check it with
   `node scripts/check-release.js --tag vX.Y.Z`, and merge it to `main`.
2. Tag that commit: `git tag vX.Y.Z && git push origin vX.Y.Z`. `.github/workflows/release.yml` runs
   every check on it and publishes the GitHub release with that section as its notes.
3. npm: the same workflow publishes the CLI only when the repository variable `NPM_PUBLISH` is
   `true`. Publish the first version by hand (`cd cli && npm publish`; its `prepublishOnly` runs the
   typecheck and the build, so the tarball carries a fresh `dist/` and `template/`). Then add a
   trusted publisher in the package settings on npmjs.com (repository `100FOUNTS/SiSaaS`, workflow
   `release.yml`) and set the variable.
4. Take the tarball URL `https://registry.npmjs.org/sisaas/-/sisaas-<version>.tgz` and its
   checksum: `curl -sL <url> | shasum -a 256`.
5. Homebrew: in the tap's copy of `sisaas.rb`, set `url` and `sha256`. Check it with
   `brew install --build-from-source ./sisaas.rb && brew test sisaas`.
6. Scoop: in the bucket's copy of `sisaas.json`, set `version`, `url` and `hash`. `checkver` and
   `autoupdate` can then keep it current (`checkver.ps1` in the bucket).

Not verified yet: neither manifest has been installed on a real machine. Do that before the first
tap/bucket release.
