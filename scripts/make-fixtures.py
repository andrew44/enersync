#!/usr/bin/env python3
"""
Builds the small tagged audio files in test/fixtures.

Needs ffmpeg on PATH and the mutagen package (pip install mutagen). The fixtures are committed,
so this only needs re-running when the set changes:

    python3 scripts/make-fixtures.py
"""
import os
import shutil
import subprocess
import sys
import tempfile

from mutagen.id3 import (
    APIC, COMM, GEOB, GRP1, ID3, POPM, PRIV, TIT1, TIT2, TKEY, TPE1, TPUB, TXXX,
)
from mutagen.flac import FLAC
from mutagen.mp4 import MP4, MP4FreeForm
from mutagen.oggvorbis import OggVorbis
from mutagen.oggopus import OggOpus
from mutagen.aiff import AIFF
from mutagen.wave import WAVE

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "test", "fixtures")

# Stand-ins for Serato's binary cue/beatgrid data, which must survive untouched.
SERATO_MARKERS = b"\x01\x01" + bytes(range(256)) * 2
SERATO_B64 = "YXBwbGljYXRpb24vb2N0ZXQtc3RyZWFtAABTZXJhdG8gTWFya2VyczIAAQFBUUZEVDB4UFVnQUFB"
PNG_1PX = bytes.fromhex(
    "89504e470d0a1a0a0000000d4948445200000001000000010806000000"
    "1f15c4890000000d4944415478da63f8cfc0f01f0005000201a4f1d1b70000000049454e44ae426082"
)


def ffmpeg(ext, args):
    tmp = tempfile.mkdtemp()
    path = os.path.join(tmp, "base." + ext)
    subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=330:duration=0.4",
         "-ac", "1", *args, "-map_metadata", "-1", path],
        check=True,
    )
    return path


def make(name, ext, args):
    src = ffmpeg(ext, args)
    dst = os.path.join(OUT, name)
    shutil.copyfile(src, dst)
    return dst


def id3_file(name, frames, version=3, ext="mp3", args=("-ar", "22050", "-b:a", "32k")):
    path = make(name, ext, list(args))
    if ext == "mp3":
        tags = ID3()
    elif ext == "aiff":
        f = AIFF(path); f.add_tags(); tags = f.tags
    else:
        f = WAVE(path); f.add_tags(); tags = f.tags
    for fr in frames:
        tags.add(fr)
    tags.save(path, v2_version=version)
    return path


def main():
    if os.path.isdir(OUT):
        shutil.rmtree(OUT)
    os.makedirs(OUT)

    title = lambda t: TIT2(encoding=3, text=[t])
    artist = TPE1(encoding=3, text=["Fixture Artist"])

    # Mixed In Key's classic "key - energy" comment, plus Serato data, artwork and a PRIV frame.
    id3_file("comment.mp3", [
        title("Comment Track"), artist,
        COMM(encoding=1, lang="eng", desc="", text=["8A - Energy 6"]),
        COMM(encoding=0, lang="eng", desc="iTunNORM", text=[" 00000000 00000000"]),
        TKEY(encoding=0, text=["8A"]),
        GEOB(encoding=0, mime="application/octet-stream", filename="", desc="Serato Markers2", data=SERATO_MARKERS),
        APIC(encoding=0, mime="image/png", type=3, desc="", data=PNG_1PX),
        PRIV(owner="www.example.com", data=b"\x00\x01\x02"),
    ])
    # Dedicated EnergyLevel tag (ID3v2.4) and a rating another app already wrote.
    id3_file("tag.mp3", [
        title("Tag Track"), artist,
        TXXX(encoding=3, desc="EnergyLevel", text=["9"]),
        COMM(encoding=3, lang="eng", desc="", text=["Great for closing"]),
        POPM(email="MusicBee", rating=64, count=5),
    ], version=4)
    id3_file("grouping.mp3", [title("Grouping Track"), artist, TIT1(encoding=3, text=["Energy 3"])])
    id3_file("grp1.mp3", [title("GRP1 Track"), artist, GRP1(encoding=3, text=["7"])])
    id3_file("label.mp3", [title("Label Track"), artist, TPUB(encoding=3, text=["5"])])
    id3_file("none.mp3", [title("No Energy Track"), artist, COMM(encoding=3, lang="eng", desc="", text=["128 BPM banger"])])
    id3_file("conflict.mp3", [
        title("Conflict Track"), artist,
        TXXX(encoding=3, desc="EnergyLevel", text=["7"]),
        COMM(encoding=3, lang="eng", desc="", text=["Energy 5 - 4A"]),
        POPM(email="Windows Media Player 9 Series", rating=255, count=0),
        POPM(email="traktor@native-instruments.de", rating=255, count=0),
    ])
    # No ID3v2 at all: just an ID3v1 comment.
    p = make("v1only.mp3", "mp3", ["-ar", "22050", "-b:a", "32k", "-id3v2_version", "0"])
    with open(p, "ab") as f:
        tag = bytearray(128)
        tag[0:3] = b"TAG"
        tag[3:3 + 13] = b"V1 Only Track"
        comment = b"Energy 4"
        tag[97:97 + 28] = comment + b"\x00" * (28 - len(comment))
        tag[127] = 255
        f.write(bytes(tag))

    id3_file("track.aiff", [title("AIFF Track"), artist, COMM(encoding=3, lang="eng", desc="", text=["2A - Energy 1"])],
             ext="aiff", args=("-ar", "8000", "-sample_fmt", "s16"))
    id3_file("track.wav", [
        title("WAV Track"), artist,
        TXXX(encoding=3, desc="EnergyLevel", text=["3"]),
        GEOB(encoding=0, mime="application/octet-stream", filename="", desc="Serato Markers2", data=SERATO_MARKERS),
    ], ext="wav", args=("-ar", "8000", "-sample_fmt", "s16"))

    p = make("track.flac", "flac", ["-ar", "8000"])
    f = FLAC(p)
    f["TITLE"] = "FLAC Track"; f["ARTIST"] = "Fixture Artist"
    f["ENERGYLEVEL"] = "8"
    f["COMMENT"] = "4A - Energy 8"
    f["RATING"] = "40"
    f["SERATO_MARKERS_V2"] = SERATO_B64
    f.save()

    p = make("comment.flac", "flac", ["-ar", "8000"])
    f = FLAC(p)
    f["TITLE"] = "FLAC Comment Track"; f["COMMENT"] = "Energy 2"; f["LABEL"] = "Some Records"
    f.save()

    p = make("track.m4a", "m4a", ["-ar", "22050", "-c:a", "aac", "-b:a", "32k"])
    f = MP4(p)
    f["\xa9nam"] = "M4A Track"; f["\xa9ART"] = "Fixture Artist"
    f["\xa9cmt"] = "11B - Energy 10"
    f["----:com.mixedinkey.mixedinkey:EnergyLevel"] = MP4FreeForm(b"10")
    f["----:com.serato.dj:markersv2"] = MP4FreeForm(SERATO_B64.encode())
    f.save()

    p = make("grouping.m4a", "m4a", ["-ar", "22050", "-c:a", "aac", "-b:a", "32k"])
    f = MP4(p)
    f["\xa9nam"] = "M4A Grouping Track"; f["\xa9grp"] = "Energy 5"
    f.save()

    p = make("track.ogg", "ogg", ["-ar", "22050", "-c:a", "libvorbis"])
    f = OggVorbis(p); f["TITLE"] = "OGG Track"; f["COMMENT"] = "Energy 7"; f.save()

    p = make("track.opus", "opus", ["-ar", "48000", "-c:a", "libopus", "-b:a", "16k"])
    f = OggOpus(p); f["TITLE"] = "Opus Track"; f["ENERGYLEVEL"] = "6"; f.save()

    total = 0
    for n in sorted(os.listdir(OUT)):
        s = os.path.getsize(os.path.join(OUT, n)); total += s
        print(f"{n:16} {s:7} bytes")
    print(f"{'total':16} {total:7} bytes")


if __name__ == "__main__":
    sys.exit(main())
