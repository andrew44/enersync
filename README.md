# EnerSync

**Turn Mixed In Key energy levels into star ratings.** EnerSync reads the 1–10 energy level
[Mixed In Key](https://mixedinkey.com/workflows/use-energy-level-detection/) writes into your
tracks and stores it as a 1–5 star rating, so you can sort and filter by energy in your DJ
software and music library.

Runs on macOS (one universal build for Intel and Apple Silicon) and Windows. Reads and writes
**MP3, AIFF, WAV and FLAC**.

![EnerSync with a library loaded](docs/screenshot.png)

## How it works

1. **Drop your crates.** Drag folders or tracks onto the window, or use *Choose folder*.
   Folders are searched recursively.
2. **Check the mapping.** Every track shows its energy level, where it was found and the stars
   it will get. Click a star in the *Energy → Stars* panel to change the mapping, or click an
   energy level to list only those tracks.
3. **Write.** EnerSync changes the rating and nothing else. *Undo last write* puts every file
   back exactly as it was, even after a restart.

### Energy → stars

| Stars | Energy | What it sounds like                                        |
| ----- | ------ | ---------------------------------------------------------- |
| ★     | 1–2    | Chill, ambient, atmospheric intros and outros              |
| ★★    | 3–4    | Warm-up, lounge, light grooves                             |
| ★★★   | 5–6    | Steady dancefloor grooves: deep house, minimal, tech house |
| ★★★★  | 7–8    | High-energy, driving, main-room                            |
| ★★★★★ | 9–10   | Peak-time anthems and massive drops                        |

The *Club* preset spreads the 5–8 range, where most dance music sits, across more stars. Any
other mapping is a click away.

### Every way Mixed In Key writes energy

Mixed In Key puts the energy level wherever its *Tag Options* say. EnerSync reads all of them:

| Where                    | Examples                                                         |
| ------------------------ | ---------------------------------------------------------------- |
| Comment                  | `Energy 7`, `7 - 4A`, `7 - 128`, `4A - 7`, `4A - 128 - 7`, `7 - F#m`, `7 - <your comment>` |
| Grouping                 | `Energy 7`, `7`, `7 - Deep House`                                |
| Label                    | `7`                                                              |
| EnergyLevel tag          | `7`                                                              |
| Title, Artist (optional) | `4A - 7 - Track name`, `Track name - 4A - 7`                     |

Keys can be Camelot (`4A`, `04A`), Open Key (`6m`) or standard (`F#m`, `Bbm`). If two places
disagree, the first one wins and the track is flagged so you can check it. The
[tag reference](docs/tag-reference.md) has every rule.

## Install

Download the latest build from the [Releases page](../../releases) (or the *Build* workflow's
artifacts):

- **macOS:** `EnerSync-x.y.z-mac-universal.dmg`. Open it and drag EnerSync into Applications.
- **Windows:** `EnerSync-x.y.z-win-x64-setup.exe` installs EnerSync (it shows the license
  agreement and lets you choose the folder). `…-portable.exe` runs without installing.

Builds without a code signing certificate show a warning the first time you open them. The
[user guide](docs/user-guide.md#install) explains how to get past it.

## Documentation

- [User guide](docs/user-guide.md): setting up Mixed In Key, using EnerSync, DJ software,
  troubleshooting
- [Tag reference](docs/tag-reference.md): exactly what is read and written, format by format
- [Building and releasing](docs/building-and-releasing.md): development, installers, code
  signing, releases
- [Licensing](docs/licensing.md): selling EnerSync and the open-source code inside it
- [Changelog](CHANGELOG.md)

## Development

Needs Node.js 22.

```sh
npm install
npm run dev        # the app, with hot reload
npm run dev:web    # just the interface, in a browser, with invented demo tracks
npm test           # tag engine and parser tests
npm run typecheck
npm run dist:mac   # on a Mac: release/EnerSync-x.y.z-mac-universal.dmg and .zip
npm run dist:win   # on Windows: setup and portable .exe
```

Every push runs the [Build workflow](.github/workflows/build.yml): tests on macOS, Windows and
Linux, a license check, then the macOS and Windows installers as downloadable artifacts. Pushing
a tag like `v1.0.0` publishes them as a GitHub release.

## License

EnerSync is proprietary software. Copyright © 2026 EnerSync. All rights reserved. Use is
governed by the [license agreement](LICENSE.txt). The open-source components it includes, and
their licenses, are listed in [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt).

EnerSync is not affiliated with Mixed In Key.
