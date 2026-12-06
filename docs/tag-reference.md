# Tag reference

Exactly what EnerSync reads and writes, format by format. EnerSync has its own tag engine,
written from the ID3v2, RIFF, AIFF and FLAC specifications (`src/engine/`).

- [Where the energy level is read from](#where-the-energy-level-is-read-from)
- [How energy text is read](#how-energy-text-is-read)
- [What is written](#what-is-written)
- [Reading the current rating](#reading-the-current-rating)
- [What a write changes, and what it doesn't](#what-a-write-changes-and-what-it-doesnt)
- [Undo](#undo)
- [Limits](#limits)

## Where the energy level is read from

Sources are checked in this order. Each can be turned off in Settings.

| Source          | MP3, AIFF, WAV (ID3v2)                                  | FLAC (Vorbis comments)                 | Fallbacks                                  |
| --------------- | ------------------------------------------------------- | -------------------------------------- | ------------------------------------------ |
| EnergyLevel tag | `TXXX` with description `EnergyLevel`, `Energy Level`, `Energy_Level` or `Energy` | `ENERGYLEVEL`, `ENERGY LEVEL`, `ENERGY_LEVEL`, `ENERGY` | |
| Comment         | `COMM` (iTunes' own `iTunNORM`, `iTunSMPB`… skipped; plain comments first) | `COMMENT`, `DESCRIPTION`               | MP3: ID3v1 comment. WAV: RIFF INFO `ICMT`. AIFF: `ANNO` chunk |
| Grouping        | `TIT1`, `GRP1` (the frame iTunes and Music use)         | `GROUPING`, `CONTENTGROUP`             | |
| Label           | `TPUB`, `TXXX:Label`, `TXXX:Publisher`                  | `LABEL`, `PUBLISHER`, `ORGANIZATION`   | |
| Title (off by default)  | `TIT2`                                          | `TITLE`                                | MP3: ID3v1. WAV: `INAM`. AIFF: `NAME` |
| Artist (off by default) | `TPE1`                                          | `ARTIST`                               | MP3: ID3v1. WAV: `IART`. AIFF: `AUTH` |

ID3v2.2 tags use the three-letter equivalents (`TXX`, `COM`, `TT1`, `TPB`, `TT2`, `TP1`). Text
in any ID3 encoding (Latin-1, UTF-16 with or without a byte order mark, UTF-8) is read, as are
fields with several values.

The first enabled source that holds an energy level decides. If another enabled source holds a
different level, the track is marked as a conflict.

## How energy text is read

Mixed In Key's Tag Options produce several shapes of text. A field is read as follows, first
match wins:

1. **The word "energy" and a level, anywhere.** `Energy 7`, `ENERGY: 7`, `Energy Level 7`,
   `EnergyLevel=7`, `8A - Energy 7`, `Energy 7 - 8A`.
2. **A run of values joined by dashes at the start of the field:** a level from 1 to 10 next to
   a key and/or a tempo. `7 - 4A`, `4A - 7`, `7 - 128`, `128 - 7`, `4A - 128 - 7`,
   `7 - 4A - 128`.
   - Keys: Camelot `1A`–`12B` (also zero-padded, `04A`), Open Key `1m`–`12d`, or standard
     notation `C`, `F#m`, `Bbm`, `A minor`.
   - Tempo: 40–250, with or without decimals or "BPM" (`128`, `128.00`, `128 BPM`).
   - Separators: `-`, `–`, `—`, `|` or `/`, with or without spaces.
3. **A level on its own:** the whole field (`7`, `07`, `E7`, `7/10`) or in front of other text
   after a spaced dash (`7 - Deep House`, `7 - www.beatport.com`).

Titles and artist names only use rules 1 and 2, also at the end of the field
(`Feel the Vibe - 4A - 7`), never rule 3: too many names are just a number.

Multi-line comments are read line by line.

Not read as energy: `Energy 11`, `Energy 0`, `Energy 6.5`, `Energy 52 - Café del Mar`,
`8A - 128` (no level), `5 - 7` (two levels), `7-Eleven` (no spaces around the dash), `Synergy 5`,
`128 BPM banger`, `Track 5 of the album`.

## What is written

| Format         | Field                                                                    | 1★ … 5★                |
| -------------- | ------------------------------------------------------------------------ | ---------------------- |
| MP3, AIFF, WAV | ID3v2 `POPM`, user `Windows Media Player 9 Series` (Windows Explorer, MusicBee, MediaMonkey, Mp3tag and most DJ software) | 1, 64, 128, 196, 255   |
|                | ID3v2 `POPM`, user `traktor@native-instruments.de` (Traktor)             | 51, 102, 153, 204, 255 |
|                | Any other `POPM` frames already in the file, on the Windows scale (optional) |                    |
| FLAC           | `RATING`, 0–100 (default) or 1–5 (foobar2000)                            | 20 … 100 or 1 … 5      |

Settings choose which POPM frames are written. If none are chosen and the file has no POPM
frame to update, the Windows frame is written anyway, so a rating is never lost.

Where the ID3v2 tag lives:

- **MP3:** at the start of the file.
- **AIFF:** in an `ID3 ` chunk. **WAV:** in an `id3 ` chunk (either spelling is read).

A file without an ID3v2 tag gets a new ID3v2.3 tag, which every DJ app reads. Existing tags
keep their version (2.2, 2.3 or 2.4).

## Reading the current rating

- **ID3:** the Windows frame if it has a rating, else the Traktor frame, else any other POPM
  frame. Values are read the way Windows reads them: 1–31 → ★, 32–95 → ★★, 96–159 → ★★★,
  160–223 → ★★★★, 224–255 → ★★★★★. Traktor's frame is read on Traktor's scale.
- **FLAC:** `RATING` values up to 5 are stars, up to 100 a percentage (20 per star), and larger
  values a 0–255 scale.

A track whose current rating already matches is *In sync* and isn't written.

## What a write changes, and what it doesn't

Only rating fields change. Every other ID3 frame (comments, keys, cue points and beatgrids such
as Serato's `GEOB` frames, artwork, private frames) keeps its exact bytes, flags and order, and
so do every other Vorbis comment and FLAC block (artwork, seek tables, cue sheets) and every
other WAV or AIFF chunk. The audio is never rewritten. A POPM frame's play counter is kept.

How the bytes get there:

- **In place.** When the tag has padding (spare space), which most tags do, the new tag is
  written over the old one at the same size. Nothing else in the file moves.
- **Growing.** When there is no room (no padding, or a file without a tag), the tag grows and
  gets fresh padding (2 KB for ID3, 4 KB for FLAC) so later writes fit in place. The audio after
  it moves, so EnerSync first copies the file to a backup next to it (instant on APFS, Btrfs and
  ReFS), and copies it back if anything goes wrong. The backup is deleted afterwards.
- **WAV and AIFF without a tag** get a new ID3 chunk at the end of the file, and the
  container's size field is updated. Nothing moves.
- Files are changed in place rather than replaced, so they keep their permissions, Finder tags
  and other extended attributes.

When EnerSync rewrites an ID3 tag, a few tag-level details that only make sense for the old
bytes are dropped: whole-tag unsynchronisation (frames are stored plainly instead), the
extended header (its checksum would be wrong), and an ID3v2.4 footer (replaced by padding).
The frames themselves are unchanged.

## Undo

Each write keeps a record of the rating fields it changed: every POPM frame (user, rating, play
counter bytes), or the FLAC `RATING` values, and whether the file had an ID3 tag. Undo puts them
back in the same places and removes frames the write added. If the write had to add a tag to a
file without one, undo removes it again, unless something else has been added to that tag
since. Files whose tag didn't have to grow end up byte for byte as they were.

The record is stored in `undo-journal.json` in EnerSync's settings folder and covers the most
recent write.

## Limits

- **Damaged ID3 tags** (a frame that runs past the end of the tag) are read as far as possible
  but never rewritten. Re-save the tags in another app first.
- **Encrypted ID3 frames** are left alone.
- **RF64/BW64 WAV files** (over 4 GB) are not supported.
- **Files that aren't what their extension says** are refused: EnerSync won't add a tag to a
  `.mp3` file that has none and no MPEG audio in its first 64 KB.
- **M4A/AAC, OGG and Opus** are not supported.
