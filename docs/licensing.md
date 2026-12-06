# Licensing

EnerSync is proprietary software that can be sold. This page explains its own license, the
open-source code inside it, and how the project keeps it that way.

This is practical guidance, not legal advice. Have a lawyer review `LICENSE.txt` before you
sell.

## EnerSync's license

`LICENSE.txt` is an end-user license agreement (EULA): users get a personal license to install
and use EnerSync, with no right to copy, redistribute, modify or reverse engineer it, no
warranty, and limited liability. The Windows installer shows it before installing, and it is
in the app under *Settings → About → License agreement*.

`package.json` is marked `"private": true` and `"license": "UNLICENSED"` (npm's term for "not
open source; all rights reserved"), so it can't be published to npm by accident.

### Before you sell

- **Put in the legal owner.** The copyright holder is written as "EnerSync". Replace it with
  your name or your company's legal name in `LICENSE.txt`, in `copyright` in
  `electron-builder.config.cjs` (shown in the app's file properties), and in `author` in
  `package.json` (shown as the publisher in Windows' installed apps list).
- **Choose the governing law.** Section 11 says the agreement is governed by the law of the
  place where the copyright holder is established. Name the country or state if you prefer.
- **Decide how licenses are sold.** The agreement covers one person on computers they own or
  control. EnerSync has no license keys or activation; add those, or sell through a store that
  handles them, if you need them.
- **Sign the apps** so users don't see security warnings: see
  [code signing](building-and-releasing.md#code-signing-and-notarization).

## Open-source code inside EnerSync

Everything that ships inside the app uses a permissive license that allows a closed-source,
paid product, as long as its notice is included:

| Component                                      | License  | What it is                       |
| ---------------------------------------------- | -------- | -------------------------------- |
| Electron                                       | MIT      | The app runtime                  |
| React, React DOM, scheduler                    | MIT      | The interface                    |
| Lucide                                         | ISC      | Icons                            |
| Inter, Unbounded, JetBrains Mono (Fontsource)  | OFL-1.1  | Fonts                            |

The tag engine that reads and writes MP3, AIFF, WAV and FLAC files is EnerSync's own code. No
tag library is used, so no copyleft code (such as the LGPL TagLib family) is involved.

The notices are met like this:

- `THIRD_PARTY_NOTICES.txt` reproduces each license in full. It is installed with the app and
  shown under *Settings → About → Open-source notices*.
- Electron includes Chromium, Node.js and the libraries they use. Their notices are in
  `LICENSES.chromium.html`, installed with the app and opened from the same screen. As in every
  Electron app, this includes Chromium's FFmpeg build, an LGPL-2.1 library that Electron ships
  unmodified as a separate shared library; its notice is in that file.
- The fonts are under the SIL Open Font License, which allows bundling them in a paid app. It
  doesn't allow selling the font files on their own, which EnerSync doesn't do.

## Keeping it that way

`npm run licenses -- --check` runs in CI on every push and fails the build if:

- a package that would ship with the app has a license outside the allowed list (MIT, ISC,
  BSD-2/3-Clause, Apache-2.0, 0BSD, Zlib, CC0, Unlicense, BlueOak, OFL);
- a runtime dependency is copyleft (GPL, LGPL, AGPL, MPL, EPL, CDDL, SSPL and similar);
- `THIRD_PARTY_NOTICES.txt` doesn't match what ships.

When you add a package the app uses, run `npm run licenses` to regenerate the notices and
commit them.

### Build tools don't ship

Development and build tools (Vite, TypeScript, electron-builder, Vitest and their dependencies)
run on the developer's machine or in CI. None of their code ends up in the app, so their licenses
place no conditions on EnerSync. One of them, lightningcss (Vite's CSS minifier), is MPL-2.0. That
would only matter if lightningcss itself were distributed, which it isn't.

The script that generates the test audio files uses ffmpeg and mutagen (GPL). They are only run
by developers to create test data, and are never part of EnerSync.

## Trademarks

Mixed In Key is a trademark of its owner. EnerSync can say it works with Mixed In Key's energy
levels, but it must not suggest it is made or endorsed by Mixed In Key, or use its logo. The
app, the README and `LICENSE.txt` say EnerSync is not affiliated with Mixed In Key.
