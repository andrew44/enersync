# Building and releasing

- [Set up](#set-up)
- [Project layout](#project-layout)
- [Tests](#tests)
- [Build the installers](#build-the-installers)
- [Continuous integration](#continuous-integration)
- [Release a version](#release-a-version)
- [Code signing and notarization](#code-signing-and-notarization)
- [Dependencies and licenses](#dependencies-and-licenses)

## Set up

You need Node.js 22 and npm.

```sh
npm install
npm run dev        # the app, with hot reload
npm run dev:web    # just the interface in a browser at http://localhost:5199, with demo tracks
```

`dev:web` uses invented tracks (add `?tracks=5000` to the address for a bigger library), so you
can work on the interface without real music files.

| Script              | Does                                                                 |
| ------------------- | -------------------------------------------------------------------- |
| `npm test`          | Tag engine and energy parser tests                                   |
| `npm run typecheck` | TypeScript, for the main process and the interface                   |
| `npm run build`     | Builds the app into `out/`                                           |
| `npm run dist:mac`  | macOS universal DMG and zip in `release/` (on a Mac)                 |
| `npm run dist:win`  | Windows installer and portable exe in `release/` (on Windows)        |
| `npm run licenses`  | Rewrites `THIRD_PARTY_NOTICES.txt` and checks licenses ([below](#dependencies-and-licenses)) |
| `npm run icon`      | Re-renders `build/icon.png` and the DMG background from their SVGs   |

## Project layout

| Path                     | What                                                                 |
| ------------------------ | -------------------------------------------------------------------- |
| `src/shared/`            | Energy parsing (`energy.ts`), mappings and rating scales (`mapping.ts`), shared types |
| `src/engine/tags.ts`     | Reading energy and ratings, writing and restoring ratings            |
| `src/engine/id3.ts`      | ID3v2.2/2.3/2.4 and ID3v1                                            |
| `src/engine/flac.ts`     | FLAC metadata blocks and Vorbis comments                             |
| `src/engine/riff.ts`     | WAV and AIFF chunks                                                  |
| `src/engine/io.ts`       | Positioned reads and safe in-place writes                            |
| `src/engine/scan.ts`     | Finding audio files in folders                                       |
| `src/main/`              | Electron main process, and the worker thread that does all file I/O  |
| `src/preload/`           | The bridge between the window and the main process                   |
| `src/renderer/`          | The interface (React)                                                |
| `test/`                  | Tests and the tagged audio files they use                            |
| `build/`                 | App icon and DMG artwork                                             |
| `scripts/`               | Notices and license check, icon rendering, test file generation      |

The interface never touches files. It asks the main process, which hands the work to a worker
thread (`src/main/worker.ts`), so the window stays smooth while thousands of files are read or
written.

## Tests

`npm test` runs the energy parser tests and the tag engine tests against the files in
`test/fixtures`. The engine tests check, for every format, that:

- every rating reads back after it's written;
- nothing but the rating changes (every other frame, comment, chunk and block, and the audio,
  compared byte for byte);
- tags with padding are written in place and tags without padding grow once;
- undo restores files byte for byte;
- unusual tags (ID3v2.2, unsynchronisation, compressed frames, old iTunes frame sizes) work, and
  damaged ones are refused;
- hundreds of cut and corrupted copies of every file never crash the reader.

`scripts/make-fixtures.py` rebuilds the test files. It needs `ffmpeg` and
`pip install mutagen`; both are development tools only, and nothing from them ships with
EnerSync.

## Build the installers

macOS builds have to be made on a Mac and Windows builds on Windows, or both by CI (below).

```sh
npm run dist:mac   # release/EnerSync-x.y.z-mac-universal.dmg and .zip
npm run dist:win   # release/EnerSync-x.y.z-win-x64-setup.exe and -portable.exe
```

Packaging is configured in `electron-builder.config.cjs`:

- **macOS:** one universal app for Intel and Apple Silicon, macOS 12 or later, in a DMG (with
  the background from `build/`) and a zip.
- **Windows:** an installer that shows `LICENSE.txt` and lets the user choose the install
  folder, and a portable exe. 64-bit.
- Both include `LICENSE.txt` and `THIRD_PARTY_NOTICES.txt`, where *Settings → About* reads
  them. electron-builder also keeps Electron's `LICENSE.electron.txt` and Chromium's
  `LICENSES.chromium.html` (in `Contents/Resources` on macOS, next to `EnerSync.exe` on Windows).

## Continuous integration

`.github/workflows/build.yml` runs on every push and pull request:

1. **Test** on macOS, Windows and Linux: type check, tests, and (on Linux) the license check.
2. **Package** on macOS and Windows. It checks the macOS app is universal (`lipo`), correctly
   signed (`codesign --verify`) and contains the license files, checks the Windows app contains
   them too, and uploads the installers as workflow artifacts (*Actions → the run → Artifacts*).
3. **Publish release**, for `v*` tags only (below).

This repository stores Git objects with SHA-256 IDs, which `actions/checkout` can't fetch, so
the workflow checks the code out with plain `git` commands instead.

## Release a version

1. Update `version` in `package.json` and add the version to `CHANGELOG.md`.
2. Commit, then tag and push:

   ```sh
   git tag v1.0.0
   git push origin v1.0.0
   ```

3. The workflow builds both platforms and creates a GitHub release named after the tag with the
   DMG, zip and both exe files attached.

## Code signing and notarization

Without certificates, the macOS app is ad-hoc signed (Apple Silicon won't run unsigned code) and
the Windows app is unsigned. Both work, but users see a warning the first time they open the
app. For a product you sell, sign both.

Add these as repository secrets (*Settings → Secrets and variables → Actions*):

| Secret                                                     | For                                                         |
| ---------------------------------------------------------- | ----------------------------------------------------------- |
| `MAC_CSC_LINK`, `MAC_CSC_KEY_PASSWORD`                     | A *Developer ID Application* certificate exported as `.p12`, base64-encoded, and its password |
| `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` | Notarization, so macOS opens the app without any warning (needs the certificate above) |
| `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD`                     | A Windows code signing certificate as `.pfx`, base64-encoded, and its password |

To base64-encode a certificate: `base64 -i cert.p12 | pbcopy` on macOS, or
`[Convert]::ToBase64String([IO.File]::ReadAllBytes("cert.pfx"))` in PowerShell.

With the macOS certificate set, the app is signed with the hardened runtime; with the Apple ID
secrets too, it is notarized. Locally, electron-builder's usual `CSC_LINK` / `CSC_NAME`
environment variables work the same way.

Many Windows certificates now come on hardware tokens or cloud signing services that can't be
exported as `.pfx`. Those need electron-builder's
[custom signing](https://www.electron.build/code-signing) instead of `WIN_CSC_LINK`.

Never commit certificates: `.gitignore` excludes `.p12`, `.pfx` and `.env` files.

## Dependencies and licenses

EnerSync is sold under its own license, so everything that ships inside it must allow that.
`npm run licenses -- --check` (run by CI) fails if:

- any package that ends up in the app (Electron, packages the source imports, and their
  dependencies) has a license other than MIT, ISC, BSD, Apache-2.0, 0BSD, Zlib, CC0, Unlicense,
  BlueOak or OFL (fonts);
- any runtime dependency in `package.json` is copyleft (GPL, LGPL, MPL, EPL and similar);
- `THIRD_PARTY_NOTICES.txt` is out of date.

After adding, removing or updating a package that ships with the app, run `npm run licenses`
and commit the updated `THIRD_PARTY_NOTICES.txt`. See [licensing](licensing.md) for the
reasoning.
