# ADR 0001: Desktop platform support and certification matrix

- Status: Accepted
- Date: 2026-08-09
- Evidence reviewed: 2026-12-16
- Applies to: packaged Sliver GUI releases; reviewed source pins Electron 45.7.0

## Context

The project produces a macOS universal application, Windows x64 installers,
and Linux x64 packages. A moving CI label such as `macos-latest` proves only
that a build ran on whichever image the provider selected that day; it does
not define a product minimum or certify that an installed package works.

The original M0 decision selected the runtime targets below. They remain
product certification targets; an Electron dependency update or a successful
build does not establish that every target has passed. The current dependency
pin is recorded in `package.json`, and the dated evidence below identifies the
actual hosts and workflows exercised.

## Decision

“Supported” means the packaged artifact installs, launches natively, imports a
bounded mTLS operator configuration, connects to the pinned-compatible server,
performs one read and one safe current-slice mutation, disconnects cleanly, and
passes the release-content checks. A successful cross-build alone is not
support evidence.

The minimum-runtime certification targets inherited from M0 are:

| Product target | Packages | Minimum-runtime certification target |
| --- | --- | --- |
| macOS arm64 | universal DMG and ZIP | macOS Ventura 13.7.8 on native Apple Silicon |
| macOS x64 | universal DMG and ZIP | macOS Ventura 13.7.8 on native Intel hardware; Rosetta is not a substitute |
| Windows x64 | NSIS and portable EXE | Windows 11 24H2, build 26100, x64, with the latest security update available on the certification date |
| Linux x64 | AppImage and Debian package | Ubuntu 22.04.5 LTS, glibc 2.35, x86_64, X11 session |

The former `Pending` column described **M0 evidence at ADR acceptance**. It was
not maintained as a current release checklist. Use the dated evidence below
when assessing a release; the historical entries were not failed current CI
checks. Full minimum-runtime acceptance still requires the exact host, package,
and workflow evidence defined in this ADR.

Release builds may also run on a current-platform lane to detect forward
compatibility. That lane is informative until its exact image version is
captured; it cannot replace a minimum-runtime lane. Linux Wayland is an
additional compatibility lane because Electron documents material window
management differences under Wayland. The X11 minimum remains the supported
baseline until the Wayland package smoke passes.

## Current verification evidence (2026-12-16)

Two distinct revisions were verified:

- Source commit [`64bda280f1af66ede16b6034aedb25e86982208e`](https://github.com/sliverarmory/sliver-gui/commit/64bda280f1af66ede16b6034aedb25e86982208e),
  with Electron 45.7.0, passed [Build and release run 49706231142](https://github.com/sliverarmory/sliver-gui/actions/runs/49706231142).
  All three native package jobs passed unit tests, content/provenance checks,
  the Electron ASAR RDP loader, and the packaged mTLS fixture. Protocol/parity
  and native Intel RDP checks passed. The full Linux Electron E2E run passed
  67 tests with one platform skip. This was a push build: signing, publication,
  and public auto-update jobs were correctly skipped.
- Published [`v0.0.7`](https://github.com/sliverarmory/sliver-gui/releases/tag/v0.0.7)
  is immutable, includes the package inventory and `SHA256SUMS`, and points to
  commit `e30209dc0364e02004ec043592697ceed136a8d9`.
  Its December 11 [release run 48867561831](https://github.com/sliverarmory/sliver-gui/actions/runs/48867561831)
  passed signed macOS/Windows packaging, Linux packaging, package content and
  signature checks, packaged mTLS tests, publication, and public automatic
  update/relaunch on all three package platforms. These release results belong
  to `v0.0.7`, not to the later source commit above.

The release job logs record these hosts and results:

| Target | Recorded host and passing evidence | Remaining scope without matching evidence in this review |
| --- | --- | --- |
| macOS arm64 | macOS 15.8.3, build 24H241, arm64: [universal package and mTLS job](https://github.com/sliverarmory/sliver-gui/actions/runs/48867561831/job/150287730061); [DMG installation and public ZIP update/relaunch](https://github.com/sliverarmory/sliver-gui/actions/runs/48867561831/job/150309671661) | Ventura 13.7.8 installed-app acceptance; live RDP acceptance for the released package |
| macOS x64 | [Native Intel helper build and execution](https://github.com/sliverarmory/sliver-gui/actions/runs/48867561831/job/150274928049) on the `macos-15-intel` lane; the released application contains both architectures | Native Intel installed GUI, live RDP, and Ventura 13.7.8 acceptance |
| Windows x64 | Windows Server 2022 Datacenter, build 20348, x64: [signed NSIS/portable packaging and mTLS job](https://github.com/sliverarmory/sliver-gui/actions/runs/48867561831/job/150287730165); [NSIS installation and public update/relaunch](https://github.com/sliverarmory/sliver-gui/actions/runs/48867561831/job/150309671869) | Windows 11 24H2 acceptance; installed portable-app and live RDP client acceptance |
| Linux x64 | Ubuntu 22.04.5 LTS, glibc 2.35, x86_64: [AppImage/DEB packaging and mTLS job](https://github.com/sliverarmory/sliver-gui/actions/runs/48867561831/job/150287730156); [public AppImage update/relaunch under Xvfb](https://github.com/sliverarmory/sliver-gui/actions/runs/48867561831/job/150309671537) | Installed DEB workflow, live RDP client, and Wayland acceptance |

Linux therefore has package/runtime evidence on the specified baseline; a
blanket statement that all four runtime lanes are untested is incorrect.
The mTLS smoke uses the deterministic loopback fixture, not an actual Sliver
server. Public update tests use baseline installers built from the release
source with version `0.0.0`, signed on macOS and Windows; they do not establish an upgrade from the
previous shipped binary or an update during an active RDP session.

Live macOS ARM RDP sign-in and clipboard/file acceptance is recorded separately
in [sign-in acceptance](../rdp-sign-in-acceptance.md) and
[file-transfer acceptance](../rdp-file-transfer-acceptance.md). Those October
runs used Electron 44.5.1 and their recorded helper builds. They do not certify
the newer runtime or the untested client/platform combinations above. No new
minimum-OS or live-server runs were performed for this documentation review.

## Transport scope

mTLS is the packaged operator transport required by the M0 application smoke.
Packaged WireGuard operator configurations, their supporting transport helpers,
and their cross-platform process certification are deferred beyond M0. This deferral is
not a waiver for implant-side WireGuard commands, which remain independently
classified in the operator parity inventory.

## Standalone Remote Desktop

The IronRDP client uses the same four execution targets as the GUI. It adds no
Windows ARM or Linux ARM package. A private Rust helper owns the connection,
credentials and protocol processing; the isolated renderer displays bounded
RGBA tiles through the same Canvas viewer on every target. It does not depend
on an operator configuration or Sliver connection. The source, feature set,
Rust 1.94.1 toolchain and native targets are pinned in
`protocol/ironrdp-provenance.json`.

The macOS package contains a universal helper with native Intel and Apple
Silicon slices and a 13.0 deployment target. Windows uses an x64 MSVC helper
with the static CRT. Linux uses an x64 GNU helper built on Ubuntu 22.04.
Build provenance, executable hashes, ABI and dependency notices are verified
before packaging. The ASAR contains the expected build record; signed macOS
and Windows helpers must also match the application's code-signing identity.

The CI package lanes are `macos-15` (arm64, universal output), `windows-2022`
(x64), and `ubuntu-22.04` (x64). A separate `macos-15-intel` lane compiles and
executes the universal helper on Intel hardware. Every package lane exercises
the actual Electron ASAR runtime loader; the default application E2E suite
also exercises offline RDP profiles and the sandboxed window. Live Windows
login and desktop interaction require the explicit `test:e2e:rdp-live` opt-in.
These checks establish the package/helper coverage listed above; they do not
establish live RDP acceptance on every client or complete every installed
package form.

Claiming full minimum-runtime support after adding this helper or updating
Electron requires fresh installed-package certification on all four targets.
That certification must include helper loading and identity verification, NLA login to a disposable
Windows host, desktop/input/clipboard behavior, and complete disconnect and
process cleanup. Historical developer-host runs and self-tests retain their
recorded scope; Rosetta execution does not certify native Intel.

## Required evidence and CI policy

Each matrix lane must retain or report:

- the package and checksum being tested;
- `sw_vers` and `uname -m` on macOS, `Get-ComputerInfo` plus the OS build and
  process architecture on Windows, or `/etc/os-release`, `uname -m`, and the
  first line of `ldd --version` on Linux;
- native install/launch, mTLS config import, connection, read, mutation,
  disconnect, and release-content test identifiers;
- whether the run used physical hardware, a VM, or a hosted runner; and
- a terminal pass/fail result linked to immutable logs.

CI build jobs must use versioned images. If a hosted provider cannot supply an
exact minimum runtime, it may build the artifact, but a dedicated VM or
physical-host job must perform the certification smoke. Updating Electron,
raising a minimum, changing an artifact format, or adding a native helper
requires an ADR/matrix review and fresh certification.

## Automatic update distribution

Stable application updates use the public `sliverarmory/sliver-gui` GitHub
Releases feed. Clients do not receive a GitHub token. macOS consumes the signed
ZIP paired with the DMG, Windows installed builds consume the signed NSIS
installer, and Linux AppImage installations consume the AppImage metadata.
The Windows portable executable remains a manual download because it has no
supported in-place updater installation contract. Debian-package updates are
also manual: the bundled updater version can invoke unauthenticated local APT
installation under elevation, so DEB users must verify a release package
against `SHA256SUMS` or switch to AppImage for automatic updates.

An exact signed annotated `vX.Y.Z` tag at the current reviewed `origin/main`
commit requests a release. The tag workflow has no signing credentials and
dispatches the build workflow on `main`. That workflow verifies the tag's
signature and exact commit before accessing the protected `release` environment,
which allows only `main` deployments and holds the signing secrets. macOS and
Windows releases fail when signing credentials are absent. The `self-signed`
profile verifies the exact pinned certificate on the outer application and
nested code and explicitly skips Apple notarization. The default Developer ID
verification path continues to require its Apple team identity. Windows release
executables must pass Authenticode verification. Linux artifacts are bound to their update metadata
by SHA-512 and all release assets are covered by the published `SHA256SUMS`
inventory.

The protected environment's `WIN_CSC_PUBLISHER_NAME` value pins
the complete Windows certificate Subject. Both signed executables and the
packaged updater configuration must match it exactly. The self-signed release
profile additionally verifies the exact certificate SHA-256 fingerprint from
`build/update-signing/manifest.json`. Retain the signing keys and certificates
across releases. A rotation requires a reviewed migration signed with the
existing key; changing the certificate Subject alone cannot preserve the
macOS installed application's signer requirement. See
[self-signed updates](../self-signed-updates.md) for installation and trust setup.

The release job stages all packages, blockmaps, and `latest*.yml` files in a
draft, verifies the uploaded inventory, and then publishes it as the latest
stable release. Draft and prerelease records are not update signals. Repository
immutable releases must be enabled before production release; the workflow
verifies that the published release is immutable. After promotion, the workflow
refuses asset replacement and performs no further release writes.
Installed builds older than the first updater-capable version require one
manual bootstrap installation.

## Consequences

- macOS universal output is one artifact, but arm64 and x64 are two independent
  installed-application certification lanes.
- Windows Server build runners do not certify the Windows 11 client runtime.
- Linux packages built on a newer distribution do not certify glibc 2.35; the
  Ubuntu 22.04.5 runtime lane is authoritative.
- M0 may complete without WireGuard operator transport only under the explicit
  scope deferral above; no UI or documentation may imply that packaged
  WireGuard connection is certified.

## References

- [Current runtime dependency pin](../../package.json)
- [Electron breaking changes](https://www.electronjs.org/docs/latest/breaking-changes)
- [Windows 10 lifecycle notice](https://learn.microsoft.com/en-us/lifecycle/announcements/windows-10-22h2-end-of-support-update)
- [macOS Ventura 13.7.8 security release](https://support.apple.com/en-us/124929)
