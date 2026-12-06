# EnerSync user guide

EnerSync takes the energy level (1–10) that Mixed In Key writes into your tracks and turns it
into a star rating (1–5) that DJ software, music players and your file browser can sort and
filter by.

- [Before you start](#before-you-start)
- [Install](#install)
- [Add your music](#add-your-music)
- [Read the overview](#read-the-overview)
- [Change the mapping](#change-the-mapping)
- [Write the ratings](#write-the-ratings)
- [Undo](#undo)
- [Settings](#settings)
- [See the stars in your DJ software](#see-the-stars-in-your-dj-software)
- [Troubleshooting](#troubleshooting)

## Before you start

### Let Mixed In Key write the energy level

Mixed In Key only puts the energy level in your files if its Tag Options ask for it. In Mixed In
Key, open *Settings → Tag Options* and choose one of:

- *Only write the Energy Level*
- *Write Key and Energy Level*
- *Write Key, Tempo, and Energy Level*

Pick where it goes (*In front of the comment* or *Overwrite the comment* is the most common), and
optionally *Write Energy Level in front of grouping* or *Overwrite Label with Energy*. EnerSync
reads all of these. Then analyse your tracks (or re-analyse them) so the tags are written.

EnerSync works with whatever Mixed In Key wrote. You don't need to change your Tag Options
just for EnerSync.

### Supported files

MP3, AIFF (`.aif`, `.aiff`, `.aifc`), WAV and FLAC. Other files in your folders are skipped.

### Back up

EnerSync only changes the rating, keeps an undo record and is tested to leave everything else
in your files byte for byte as it was. It is still good practice to have a backup of your music
library before changing thousands of files with any app.

## Install

### macOS

Open `EnerSync-x.y.z-mac-universal.dmg` and drag EnerSync into *Applications*. The same app runs
natively on Intel and Apple Silicon Macs (macOS 12 or later).

If the build isn't signed with an Apple Developer ID, macOS says the app "can't be opened" or
is from an unidentified developer the first time. Open *System Settings → Privacy & Security*,
scroll down and click *Open Anyway*. If macOS says the app is damaged, run this in Terminal:

```sh
xattr -dr com.apple.quarantine /Applications/EnerSync.app
```

The first time EnerSync opens music on your Desktop, in Documents or Downloads, or on an external
or network drive, macOS asks whether to allow it. Click *Allow*: EnerSync can't read or rate
those files otherwise.

### Windows

Run `EnerSync-x.y.z-win-x64-setup.exe`. It shows the license agreement, lets you choose where
to install, and adds Start menu and desktop shortcuts. `…-portable.exe` runs without installing.

If the build isn't code signed, SmartScreen says it protected your PC. Click *More info → Run
anyway*.

## Add your music

Drag folders or tracks anywhere onto the window, or click *Choose folder*. Once tracks are
loaded, *Add folder* and the *Add tracks* button in the title bar add more, and the bin button
clears the list. Folders are searched recursively; hidden folders and macOS `._` files are
skipped.

Scanning only reads tags, so it is fast: thousands of tracks take a second or two. Nothing is
written until you click *Write*.

## Read the overview

**The cards at the top** count your tracks, how many have an energy level, how many will get a
new or changed rating (*Ready to write*), and how many need a look: tracks with no energy level,
tracks whose tags disagree (*conflicts*) and files that couldn't be read.

**The track list** has a row per track:

| Column   | Shows                                                                                         |
| -------- | --------------------------------------------------------------------------------------------- |
| Energy   | The energy level. A small flag means two tags disagree.                                       |
| Track    | Title and artist (or the file name).                                                          |
| Found in | Which tag the energy came from and its text. With a conflict, the other value is shown too (`≠ Comment 5`). Hover for every tag that held an energy level. |
| Type     | MP3, AIFF, WAV or FLAC.                                                                       |
| Now      | The rating in the file now, or *unrated*.                                                     |
| New      | The rating EnerSync will write.                                                               |
| Status   | *New rating* (unrated now), *Update* (rated differently now), *In sync* (already right), *Kept* (rated, and *Only unrated tracks* is on), *No energy*, or why the file couldn't be read. |

Click a column header to sort. Use the filters (*All*, *To write*, *In sync*, *No energy*,
*Conflicts*, *Errors*) and the search box (title, artist, file name or tag text) to narrow the
list. Double-click a row to show the file in Finder or Explorer.

## Change the mapping

The *Energy → Stars* panel lists energy levels 1–10, grouped into Mixed In Key's bands (Chill,
Warm-up, Groove, Peak), with a bar showing how many of your tracks have each level.

- **Click a star** next to a level to change the rating that level gets.
- **Presets:** *MIK Guide* follows Mixed In Key's guide (1–2 → ★, 3–4 → ★★, 5–6 → ★★★,
  7–8 → ★★★★, 9–10 → ★★★★★). *Club* spreads the 5–8 range, where most dance music sits, across
  more stars (1–3 → ★, 4–5 → ★★, 6 → ★★★, 7 → ★★★★, 8–10 → ★★★★★). Any change of your own is
  *Custom*.
- **Click an energy level** to list only tracks with that level; click it again to show all.

Your mapping and settings are remembered.

## Write the ratings

Click *Write N ratings*. EnerSync shows how many tracks will get each rating and which fields
it will write (turn this summary off in Settings). Click *Write ratings* to start.

Only tracks marked *New rating* or *Update* are written. *Stop* finishes the file in progress
and stops; everything written so far can still be undone. When it's done, EnerSync re-reads
every file it changed, so the list shows what is really on disk. Files that couldn't be changed
(read-only, locked by another app, or with a damaged tag) are listed with the reason.

## Undo

*Undo last write* appears after a write. It puts back every rating that write changed, exactly
as it was, including play counters other apps stored with their ratings. If EnerSync had to add
a tag to a file that had none, undo removes it again, leaving the file byte for byte as before.

The undo record is saved, so it still works after you quit and reopen EnerSync. It covers the
most recent write.

## Settings

Open *Settings* with the sliders button in the top-right corner.

**Where to look for energy.** The tags EnerSync reads, in order: the dedicated EnergyLevel tag,
Comment, Grouping, Label, Title and Artist. The first one that holds an energy level wins; if
another holds a different level, the track is flagged as a conflict. Turn off any you don't
use. *Title* and *Artist* are off by default and only count when the energy is next to a key or
tempo (`4A - 7 - Track name`), because many titles and names contain numbers.

**Tracks that already have a rating.** *Overwrite* (the default) rates every track from its
energy. *Only unrated tracks* leaves tracks that already have a rating alone.

**MP3 · AIFF · WAV.** These store ratings in ID3 "Popularimeter" (POPM) frames, one per app.

- *Windows & most apps* writes the frame Windows Explorer, MusicBee, MediaMonkey, Mp3tag and most
  DJ software read.
- *Traktor* writes Traktor's own rating frame.
- *Update ratings from other apps* also updates rating frames other apps have already written,
  so they all agree.

**FLAC.** Ratings go in the `RATING` field, on a 0–100 scale (most apps) or 1–5 (foobar2000).

**Confirm before writing.** Shows the summary before any file is changed.

**About** links to Mixed In Key's energy guide, the license agreement and the open-source
notices.

## See the stars in your DJ software

DJ software keeps its own copy of your tags in its library, so it won't show the new ratings
until it reads the files again. In rekordbox, select the tracks, right-click and choose
*Reload Tag*. Other apps have a similar option to re-read tags from files or re-import tracks.

Star rating support varies between apps and versions. The
[tag reference](tag-reference.md#what-is-written) lists exactly which fields EnerSync writes, so
you can check them against your software.

## Troubleshooting

**A track says "No energy".** Check that Mixed In Key wrote its tags (see
[Before you start](#before-you-start)) and that the tag it uses is turned on in Settings. The
*Found in* column and the hover text show what EnerSync read. Energy in the title or artist is
only read with the *Title* or *Artist* source turned on.

**A track has a conflict.** Two tags hold different energy levels, often an old comment from
an earlier analysis. EnerSync uses the first tag in the Settings order. Turn off the source you
don't trust, or fix the tag in Mixed In Key.

**"File is read-only or locked".** The file is read-only, on a read-only drive, or open in
another app that locks it (on Windows, close DJ software that is playing or analysing it). Fix
that and write again: tracks already rated are skipped.

**"The ID3 tag in this file is damaged".** The tag is cut off or corrupt, so EnerSync won't
rewrite it in case data is lost. Re-save the file's tags in another tag editor, then try again.

**"Large (RF64) WAV files are not supported".** WAV files over 4 GB use a different layout that
EnerSync doesn't write.

**The stars don't show in my DJ software.** Make it re-read the tags (above). For Traktor, make
sure the *Traktor* rating frame is on in Settings.

**Where are settings stored?** In EnerSync's folder in your user profile: `~/Library/Application
Support/EnerSync` on macOS, `%APPDATA%\EnerSync` on Windows. Deleting `settings.json` there
resets the settings; `undo-journal.json` is the undo record.
