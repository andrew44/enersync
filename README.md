# EnerSync

**Turn Mixed In Key energy levels into star ratings.** EnerSync reads the 1–10 energy level
[Mixed In Key](https://mixedinkey.com/harmonic-mixing-guide/sorting-playlists-by-energy-level/)
writes into your tracks and stores it as a 1–5 star rating, so you can sort and filter by energy
in your DJ software and music library.

Runs on macOS (one universal build for Intel and Apple Silicon) and Windows.

![EnerSync with a library loaded](docs/screenshot.png)

## How it works

1. **Drop your crates.** Drag folders or tracks onto the window, or use *Choose folder*.
   Folders are searched recursively.
2. **Check the mapping.** Every track shows its energy level, where it was found and the stars
   it will get. Click a star in the *Energy → Stars* panel to change the mapping, or click an
   energy level to list only those tracks.
3. **Write.** EnerSync changes the rating field and nothing else. *Undo last write* puts every
   rating back as it was, even after a restart.

### Energy → stars

The default follows Mixed In Key's guide:

| Stars | Energy | What it sounds like                                    |
| ----- | ------ | ------------------------------------------------------ |
| ★     | 1–2    | Chill, ambient, atmospheric intros and outros          |
| ★★    | 3–4    | Warm-up, lounge, light grooves                         |
| ★★★   | 5–6    | Steady dancefloor grooves: deep house, minimal, tech house |
| ★★★★  | 7–8    | High-energy, driving, main-room                        |
| ★★★★★ | 9–10   | Peak-time anthems and massive drops                    |

The *Club* preset spreads the 5–8 range, where most dance music sits, across more stars
(1–3 → ★, 4–5 → ★★, 6 → ★★★, 7 → ★★★★, 8–10 → ★★★★★). Any other mapping is a click away.

### Where the energy level is read from

Mixed In Key can write the energy level to different places depending on its Tag Options.
EnerSync checks these, in this order (each can be turned off in Settings):

| Source           | Examples                                        | Tag read                                            |
| ---------------- | ----------------------------------------------- | --------------------------------------------------- |
| MIK energy tag   | `6`                                             | ID3 `TXXX:EnergyLevel`, Vorbis `ENERGYLEVEL`, MP4 `----:…:EnergyLevel` |
| Comment          | `8A - Energy 6`, `Energy 6 - 8A`, `8A - 124 - Energy 6`, `8A - 6` | ID3 `COMM` (iTunes' own comments skipped), Vorbis `COMMENT`, MP4 `©cmt` |
| Grouping         | `Energy 6`, `6`                                 | ID3 `TIT1` and `GRP1`, Vorbis `GROUPING`, MP4 `©grp` |
| Label            | `6`                                             | ID3 `TPUB`, Vorbis `LABEL`/`PUBLISHER`/`ORGANIZATION` |
| Title (off by default) | `Energy 6 - Track name`                   | Only the explicit `Energy N` form                   |

If two sources disagree, the first one wins and the track is flagged as a conflict so you can
check it.

### Where the rating is written

| Format           | Field                                                                 | 1★ … 5★              |
| ---------------- | --------------------------------------------------------------------- | -------------------- |
| MP3, AIFF, WAV   | ID3v2 `POPM`, user `Windows Media Player 9 Series` (Explorer, MusicBee, MediaMonkey, Mp3tag and most DJ software) | 1, 64, 128, 196, 255 |
|                  | ID3v2 `POPM`, user `traktor@native-instruments.de` (Traktor)          | 51, 102, 153, 204, 255 |
|                  | Any other `POPM` frames already in the file are updated to match (optional) | |
| FLAC, OGG, Opus  | Vorbis `RATING`, 0–100 (default) or 1–5 (foobar2000)                  | 20 … 100 or 1 … 5     |
| M4A              | iTunes-style `rate` atom, 0–100                                       | 20 … 100             |

Play counts in existing `POPM` frames are kept. Existing ID3v2 versions are kept, and new ID3v2
tags are written as v2.3, which every DJ app reads.

### Seeing the stars in your DJ app

DJ apps keep their own copy of your tags, so they won't show the new ratings until they re-read
the files. In rekordbox, select the tracks, right-click and choose *Reload Tag*. Other apps have
a similar re-read or re-import option. Star rating support varies between DJ apps and versions;
the table above lists exactly what EnerSync writes, so you can check it against yours.

## What it won't touch

Only rating fields change. Cue points and beatgrids (Serato `GEOB` frames and atoms), artwork,
keys, comments, every other tag and the audio itself are left as they are. The test suite
checks this on every format: it compares the audio bytes before and after every write, and
checks that Serato data, artwork and the ID3 version survive.

## Install

Download the latest build from the [Releases page](../../releases) (or the *Build* workflow's
artifacts):

- **macOS:** `EnerSync-x.y.z-mac-universal.dmg`. Open it and drag EnerSync into Applications.
- **Windows:** `EnerSync-x.y.z-win-x64-setup.exe` to install, or `…-portable.exe` to run without
  installing.

Builds without a code signing certificate (see below) show a warning the first time:

- **macOS** says the app "can't be opened" or is from an unidentified developer. Open
  *System Settings → Privacy & Security*, scroll down and click *Open Anyway*. If macOS says the
  app is damaged, run `xattr -dr com.apple.quarantine /Applications/EnerSync.app` in Terminal.
- **Windows** SmartScreen says it protected your PC. Click *More info → Run anyway*.

## Development

Needs Node.js 22.

```sh
npm install
npm run dev        # the app, with hot reload
npm run dev:web    # just the interface, in a browser, with invented demo tracks
npm test           # tag engine tests against the files in test/fixtures
npm run typecheck
```

Project layout:

| Path                 | What                                                          |
| -------------------- | ------------------------------------------------------------- |
| `src/shared/`        | Energy parsing, mappings and rating scales (shared by all)    |
| `src/engine/`        | Reading and writing tags ([node-taglib-sharp](https://github.com/benrr101/node-taglib-sharp)), folder scanning |
| `src/main/`          | Electron main process and the worker thread that does file I/O |
| `src/preload/`       | The bridge between the window and the main process           |
| `src/renderer/`      | The interface (React)                                         |
| `test/`              | Tests and the tagged audio fixtures                           |
| `build/`             | Icon and DMG artwork (`npm run icon` re-renders them from the SVGs) |

`scripts/make-fixtures.py` rebuilds the test audio files (needs `ffmpeg` and `pip install mutagen`).

### Building the apps

```sh
npm run dist:mac   # on a Mac: release/EnerSync-x.y.z-mac-universal.dmg and .zip
npm run dist:win   # on Windows: setup and portable .exe
```

Each push runs the [Build workflow](.github/workflows/build.yml): tests on Linux, macOS and
Windows, then the macOS universal DMG and the Windows installers as downloadable artifacts.
Pushing a tag like `v1.0.0` also publishes them as a GitHub release.

### Code signing (optional)

Without certificates the macOS app is ad-hoc signed (Apple Silicon requires a signature) and the
Windows app is unsigned. To sign, add these repository secrets:

| Secret                           | For                                                         |
| -------------------------------- | ----------------------------------------------------------- |
| `MAC_CSC_LINK`, `MAC_CSC_KEY_PASSWORD` | Base64 `.p12` Developer ID Application certificate and its password |
| `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` | macOS notarization (needs the certificate above) |
| `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD` | Base64 `.pfx` Windows code signing certificate and its password |

Locally, electron-builder's usual `CSC_LINK` / `CSC_NAME` environment variables work too.

EnerSync is not affiliated with Mixed In Key.
