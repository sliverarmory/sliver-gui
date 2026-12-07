# Credential cracking

The **Credentials → Crack** tab operates the connected Sliver server's crack
queue and registered Crackstations. A Crackstation may be managed by the Local
or Cloud deployment manager or registered independently. The deployment
manager provisions workers; the Crack tab runs jobs against workers already
connected to the selected server.

## Create a run

In **Crack → New run**, search for hash-bearing credentials and select the
ones to include. Selections use exact server credential IDs and persist while
searching or loading more rows. Changing the connected server clears them. A run
uses one hash type; create separate runs for different types. The server also
accepts a credential collection alongside selected IDs and deduplicates the
union. Plaintext-only credentials cannot be cracked, and already cracked
credentials are excluded unless **Include cracked** is enabled. Review the
fresh eligibility preview before submitting.

Use **New run** to choose an attack mode, supply its inputs, and set the
Hashcat options. Common options have dedicated controls. **Advanced options**
exposes the pinned console's remaining options with their original names and
types, including options that Hashcat v7 has deprecated or removed. A run is
submitted through a fixed, validated main-process RPC; the renderer does not
execute a console command. Options containing hashes, standard input, or
passwords are transient and are not saved as run presets.

The root `crack` command also supports no-argument status and synchronous
queries such as backend information, keyspace, candidate count, lookup,
identification, and hash information. These queries do not create jobs. An
exact Crackstation can be selected for a synchronous query.

## Console command coverage

| Sliver console command | Crack tab location |
| --- | --- |
| `crack` | New run, diagnostic query, and the Jobs dashboard |
| `crack stations`, `crack benchmarks` | Resources, including device details and the full benchmark toggle |
| `crack jobs`, `crack job`, `crack top` | Jobs list, detail, and live telemetry |
| `crack job pause`, `resume`, `cancel`, `rm` | Job actions in Jobs |
| `crack wordlists`, `rules`, `hcstat2` | Resource lists by type |
| `crack wordlists add/rm`, `rules add/rm`, `hcstat2 add/rm` | Resource upload and removal |

The advanced option catalog contains all 155 flags in the pinned root console
command. Selector flags use the guided controls above. `--segment-size` remains
visible for parity but is disabled because Hashcat v7 removed it. The Jobs
view exposes its own polling interval and a bounded RPC timeout for the
`jobs` and `job` views.

## Jobs and results

**Jobs** shows recent jobs and their status, progress, tasks, and results.
Pause, resume, cancel, and remove are available when the server permits the
transition. The live view corresponds to `crack top`. Closing the tab stops
local monitoring but does not cancel a remote job. A successful recovery can
update every matching server credential, even if only one matching ID was
selected. Refreshing the credential inventory follows the server event.

Job details returned by Sliver may contain recovered plaintext, hashes, and
worker output. The GUI shows a bounded, redacted summary by default and
requires an explicit reveal for a result's plaintext. Do not include secrets
in screenshots, diagnostics, or support logs.

## Crack files and stations

**Resources** lists connected stations and cached benchmarks. It also lists,
uploads, and removes server-managed wordlists, rules, and hcstat2 files. The
main process opens local files and uploads them in bounded chunks with an
integrity check. Removing a file in use by active work is rejected by the
server. File references selected from this library use `crackfile://` URIs.

Most other path-valued advanced options are interpreted on the
**Crackstation host**, not the GUI host. Use the managed file library where
available, and only enter a worker-local path when that is intentional.
`keyboard-layout-mapping` is the exception: the GUI reads that local file in
the main process and sends its bounded contents with the run.

## Verification

Use disposable credentials, assets, and jobs for real-server tests. The
automated Electron journey covers selection, run review, job controls, and
resource management with a simulated backend. A separate opt-in live journey
connects to a local Sliver server and Crackstation, submits a disposable test
hash, observes its result, and removes its test records.

Run the live journey with a loopback operator config and an idle Crackstation
that has a positive MD5 benchmark rate:

```sh
SLIVER_GUI_E2E_CONFIG=/absolute/path/to/operator.cfg npm run test:e2e:crack-live
```

The test waits for worker readiness before creating records, then uses unique
markers and verifies cleanup of its job, wordlist, and credential. It does not
modify the Crackstation benchmark cache.
