# Changelog

All notable changes to EnerSync. Versions follow [semantic versioning](https://semver.org).

## 1.0.0 (unreleased)

The first version.

### Reads every way Mixed In Key writes energy

- Comments: `Energy 7`, `7 - 4A`, `7 - 128`, `4A - 7`, `4A - 128 - 7`, `7 - 4A - 128`, a level
  in front of an existing comment (`7 - www.beatport.com`), with Camelot, Open Key or standard
  key names.
- Grouping (`7 - Deep House`), Label (`7`), the dedicated EnergyLevel tag, and optionally the
  title or artist (`4A - 7 - Track name`).
- Several sources at once: the first one wins, and tracks where they disagree are flagged.

### Writes star ratings

- MP3, AIFF and WAV: ID3v2 Popularimeter frames for Windows and most apps, for Traktor, and
  optionally any other app's frame already in the file.
- FLAC: the `RATING` field, on a 0–100 or 1–5 scale.
- Mapping presets (Mixed In Key's guide, Club) or any custom mapping.
- Only the rating changes: every other tag, cue points, beatgrids, artwork and the audio stay
  byte for byte as they were. Writes happen in place whenever the tag has room.
- Undo for the last write, which survives a restart and restores files byte for byte.

### App

- macOS universal app (Intel and Apple Silicon) in a DMG, Windows installer and portable exe.
- Scans thousands of tracks in about a second, with a virtualized track list, filters, search
  and sorting.
- License agreement and open-source notices in the app and the Windows installer.
