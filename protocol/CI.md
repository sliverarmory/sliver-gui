# Protocol and parity CI wiring

The root package and workflow wiring consume the published client without
mutating or rebuilding it. The current `package.json` script surface is:

```json
{
  "scripts": {
    "protocol:check": "node ./scripts/protocol-check.mjs",
    "protocol:fetch": "node ./scripts/protocol-fetch-baseline.mjs",
    "protocol:client": "node ./scripts/protocol-verify-client-package.mjs",
    "parity:generate": "node ./scripts/parity-generate.mjs",
    "parity:check": "node ./scripts/parity-check.mjs"
  }
}
```

`protocol:client` replaces the historical wrapper reconstruction and vendor
verification commands. Arguments follow npm's `--` separator. For example:

```sh
npm run parity:check -- --source /tmp/sliver-baseline --regenerate
```

The workflow runs a dedicated Linux protocol job before the platform build
matrix. It installs the exact production subset of the root package lock, so
`node_modules/sliver-script` is the registry package without requiring the
HeroUI Pro development dependency. Protobuf generation remains in upstream
`sliver-script`; this job consumes and validates the published package and its
locks without installing a second generator.

See the maintained [`protocol-parity` job](../.github/workflows/build-and-release.yml)
for the exact runtime versions, pinned actions, and validation commands.

`protocol:check` first verifies the installed registry package against the root
package lock and `sliver-script-provenance.json`. It validates the package's own
consumer-neutral integration metadata and checks the package's declared Sliver
commit and tree against the GUI baseline. The exact package tree and upstream
lock bytes are already pinned by provenance. The job then fetches only the pinned
Sliver repository into a fresh temporary directory and verifies the GUI command
inventory/report. The job neither generates protobuf downstream nor interprets
the upstream output/toolchain details.
