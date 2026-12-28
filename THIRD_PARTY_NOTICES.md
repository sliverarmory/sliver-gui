# License and source notice

Sliver GUI is copyright (C) 2026 Sliver GUI contributors.

Sliver GUI is distributed under the GNU General Public License, version 3 or
later. The canonical license text is in `LICENSE`, with an SPDX-named copy in
`LICENSES/GPL-3.0-or-later.txt`. Sliver GUI is not dual-licensed under MIT or
Apache-2.0; those texts apply only to the separately identified third-party
components described below.

Portions of Sliver GUI originated from Angular Electron, copyright (c) 2018
Maxime Gris, and were provided under the MIT License. The MIT license text is
reproduced in `LICENSES/MIT.txt`; that attribution does not change the license
of the combined Sliver GUI application.

The application bundles `sliver-script` version 2.0.0-rc.8, the TypeScript
client for the Sliver Implant Framework, copyright Bishop Fox. It is
distributed under GPL-3.0-or-later. Native packages retain the exact published
npm package's license, source, build metadata, and protobuf/integration locks
under `node_modules/sliver-script/`; registry and source-tag provenance are
pinned in `protocol/sliver-script-provenance.json`.

The application bundles `ghostty-web` version 0.4.0, including its
`ghostty-vt.wasm` terminal runtime. Ghostty Web is copyright (c) 2025 Coder and
is distributed under the MIT License. Its package, source commit, npm integrity,
upstream Ghostty submodule commit, runtime size, and SHA-256 are pinned in
`protocol/ghostty-web-provenance.json`; the complete MIT license text is
available in `LICENSES/MIT.txt`, the retained package license, and the generated
`dist/THIRD_PARTY_LICENSES.txt` shipped with native packages. Source:
https://github.com/coder/ghostty-web

The Text Editor bundles Monaco Editor 0.58.0, copyright Microsoft Corporation,
distributed under the MIT License. Its exact package integrity is retained in
`package-lock.json`, with license texts in the generated dependency inventory.
Monaco's bundled stylesheet/markup insertion seams are
adapted at build time for the application's strict CSP; those local adaptations
are part of the corresponding Sliver GUI source. Upstream source:
https://github.com/microsoft/monaco-editor.

The application bundles `node-pty` version 1.1.0 to run the native Sliver
client inside a main-process-owned pseudoterminal. Node-pty is copyright
Microsoft Corporation and other contributors and is distributed under the MIT
License. Its retained package license and the complete MIT text are included in
the native package and generated dependency inventory. Source:
https://github.com/microsoft/node-pty

The Overview renderer bundles React Flow (`@xyflow/react` 13.1.0), copyright
webkid GmbH, under the MIT License. Its automatic layout uses `elkjs` 0.12.2,
whose Eclipse Public License 2.0 and secondary-license notice are preserved in
the generated `dist/THIRD_PARTY_LICENSES.txt`. Exact versions and package
integrities are recorded in `package-lock.json`. Upstream source:
https://github.com/xyflow/xyflow and https://github.com/kieler/elkjs.

The renderer embeds the following unmodified terminal font files under the SIL
Open Font License, Version 1.1. The complete OFL text is reproduced in
`LICENSES/OFL-1.1.txt`, and exact source tags, commits, URLs, sizes, and SHA-256
digests are pinned in `protocol/terminal-fonts-provenance.json`:

- Fira Code 6.2: Copyright (c) 2014, The Fira Code Project Authors
  (https://github.com/tonsky/FiraCode).
- JetBrains Mono 2.304: Copyright 2020 The JetBrains Mono Project Authors
  (https://github.com/JetBrains/JetBrainsMono).
- Cascadia Mono 2407.24: Copyright (c) 2019 - Present, Microsoft Corporation,
  with Reserved Font Name Cascadia Code.
- Source Code Pro 2.042R-u/1.062R-i/1.026R-vf: © 2023 Adobe
  (http://www.adobe.com/), with Reserved Font Name 'Source'. All Rights
  Reserved. Source is a trademark of Adobe in the United States and/or other
  countries.

These font notices and the OFL terms apply only to the named font files and do
not dual-license Sliver GUI. Source repositories:
https://github.com/tonsky/FiraCode,
https://github.com/JetBrains/JetBrainsMono,
https://github.com/microsoft/cascadia-code, and
https://github.com/adobe-fonts/source-code-pro.

sIRC bundles the unmodified `FSEX302.ttf` from
[Fixedsys Excelsior v3.09.10](https://github.com/kika/fixedsys/releases/tag/v3.09.10)
by Darien Valentine and Kirill Pertsev. The authors released the font into
the public domain, with [CC0 as a fallback](https://github.com/kika/fixedsys#distribution-terms)
where a public domain dedication is unavailable.

Evangelion UI is published by Soham Waychal under the MIT License. The
renderer vendors the Original theme's tokens and primitive styles from the
[Evangelion UI registry](https://www.ff.bio/r/eva-ui.json), SHA-256
`76d8a9fc2e0e20085c2851681ee824acdc3b64ad0ff37df6dc4c0ee41173eb8c`.
The local adaptation scopes those styles to the selected interface, uses
the document body as the shell, and bundles fonts for offline rendering.
The license is reproduced in `LICENSES/Evangelion-UI-MIT.txt`.

The renderer also vendors these MIT-licensed Eva React components and their styles.
The digests identify the registry responses used for this version.

| Registry item | SHA-256 |
| --- | --- |
| [Stat tile](https://www.ff.bio/r/eva-stat-tile.json) | `2bb75b1670fc22332d1561206c146fd23715dd966f538919bddcc7de5afe1e9a` |
| [Status plate](https://www.ff.bio/r/eva-status-plate.json) | `dc51b7d8ffb2686ac29a37fa91df3d38d3817c42a8f217ef8e977cb18c5434d9` |
| [Offset Strips](https://www.ff.bio/r/eva-offset-strips.json) | `ceb17ae4ce87b871ac383ab8a109efd5b21e62ea76c0bb9e1022624ac7529216` |
| [Countdown digits](https://www.ff.bio/r/eva-countdown.json) | `473fb8f11886c0fc63ca63b86d2559c6ec4d9e7d5437f26cd36f084696a3f8c9` |
| [Shared tile, plate and strip styles](https://www.ff.bio/r/eva-sync-styles.json) | `a15bc020d869a8ffd5892775aab22f1499d19ef5b3016a63f89715c6f76571a7` |
| [Progress](https://www.ff.bio/r/eva-progress.json) | `5a8cc803e986fc1b7791bd7d2fc97d7731bb84747cc98a2e06155b048fc594fd` |
| [Logic Flow](https://www.ff.bio/r/eva-flow.json) | `d45f4fb7f778faf3a83c258632c2f7f2a619196bac1a4ac18affe78d2c34db1d` |
| [Hex Field](https://www.ff.bio/r/eva-hex-field.json) | `fa8b5af0741c043bd74cc71d7524dd0a1ad7f1f4fbbd831401489cbb3f43a3f2` |
| [Waveform](https://www.ff.bio/r/eva-waveform.json) | `add6cc42d99762a0d6ecc81a884e922cb6ed1e95a9466b6d9e00c3aeb1b3da75` |
| [Original Hex Field and Waveform colors](https://www.ff.bio/r/eva-ui.json) | `74ac329a9da9492aa73c2285d4dac02537c8903359c08f0a47623692d1b39e64` |
| [Level Bars](https://www.ff.bio/r/eva-level-bars.json) | `8ed7e642d42c2fdf58964df691d85b34e350d48148d08464b988d0a2cc213280` |
| [Toast](https://www.ff.bio/r/eva-toast.json) | `94bb98001ab003aa973189d2c0bf2c1c3a44d5c122f9a723cd2eaa437f0bf680` |
| [Alert Dialog](https://www.ff.bio/r/eva-alert-dialog.json) | `3f36edf584e3464a01b3a841bb060493263984855181dbd89589d4052ef95a71` |

The tile and plate use the original React source. Progress omits an unset optional
formatter for strict TypeScript checking. The bundled CSS scopes the Original
theme rules to Eva mode and honors the application's reduced-motion setting.
Overview adapts Logic Flow’s register stacks and link paths to display its own
resources and relationships using the existing graph layout.
Offset Strips plots recorded timestamps and known overdue periods using the
registry’s strip, time axis, value column and status tag.
Its value column uses the Countdown digit polygons and separators with variable-length clocks.
Settings adapts Hex Field and Waveform to compact SVG previews using the Original
colors. Level Bars uses the selected palette colors and localized luminance values.
The [Toast markup](https://www.ff.bio/ui/evangelion/components/toast) is adapted
for the existing HeroUI queue, stacking and React Aria announcement slots.
Progress, [Alert Dialog](https://www.ff.bio/ui/evangelion/components/alert-dialog),
[button](https://www.ff.bio/ui/evangelion/components/button),
[switch](https://www.ff.bio/ui/evangelion/components/switch), and
[segmented control](https://www.ff.bio/ui/evangelion/components/segmented-control)
use the Apache-2.0 packages `@ui-sdk/core` and `@ui-sdk/react` at the
registry-specified version `0.1.0-beta.24`.

The Eva interface embeds unmodified Latin WOFF2 files from Fontsource
5.3.1 under the SIL Open Font License, version 1.1. The license text is
included in `LICENSES/OFL-1.1.txt`.

- Barlow Condensed Medium and Bold. Copyright 2017 The Barlow Project Authors.
  [Fontsource package](https://www.npmjs.com/package/@fontsource/barlow-condensed/v/5.3.1)
- Courier Prime Bold. Copyright 2015 The Courier Prime Project Authors.
  [Fontsource package](https://www.npmjs.com/package/@fontsource/courier-prime/v/5.3.1)
- League Gothic Regular. Copyright 2010 The League Gothic Project Authors.
  [Fontsource package](https://www.npmjs.com/package/@fontsource/league-gothic/v/5.3.1)
- Newsreader Bold. Copyright 2020 The Newsreader Project Authors.
  [Fontsource package](https://www.npmjs.com/package/@fontsource/newsreader/v/5.3.1)
- Share Tech Mono Regular. Copyright (c) 2012, Carrois Type Design, Ralph du
  Carrois (www.carrois.com post@carrois.com), with Reserved Font Name 'Share'.
  [Fontsource package](https://www.npmjs.com/package/@fontsource/share-tech-mono/v/5.3.1)

The application uses the open-source `@heroui/react` and `@heroui/styles`
packages. Both 3.2.9 package manifests and bundled licenses specify Apache-2.0.
Sliver GUI includes the license text in `LICENSES/Apache-2.0.txt` and the
generated dependency inventory.

The complete corresponding source for a released binary is the Sliver GUI
repository at the matching version tag together with the retained source for
the exact published `sliver-script` package:

https://github.com/sliverarmory/sliver-gui
https://github.com/sliverarmory/sliver-script/tree/v2.0.0-rc.8

GitHub release pages provide source archives for the matching tag alongside
the native application packages. Build instructions are in `README.md`.

Electron and Chromium license notices are also included by Electron in each
native application package. Each package also exposes
`resources/licenses/THIRD_PARTY_LICENSES.txt`, generated from the exact
installed dependency tree, with declared license identifiers and available
license/notice texts.

HeroUI Pro is currently included only as compiled application code under the
separate HeroUI Pro License Agreement; it is not covered by the GPL, MIT, or
Apache-2.0 license texts above. Its source code, CI token, and licensed package
are not distributed. A valid HeroUI Pro license is required to build or
redistribute the current application. Adding the open-source license texts does
not resolve that separate compatibility issue.
