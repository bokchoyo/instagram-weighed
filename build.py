"""Builds your own "Instagram, Weighed" page from an Instagram export.

    python build.py                      asks for the export folder
    python build.py "path/to/export"     or pass it straight in

Needs Python 3.9 or newer and nothing else. Everything stays on this computer.
"""

from __future__ import annotations

import argparse
import gc
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import webbrowser
from pathlib import Path

import analyze

HERE = Path(__file__).resolve().parent
ASSETS = HERE / "assets"


def is_export(folder):
    return (folder / "your_instagram_activity").is_dir()


def find_export(path):
    """Every folder that belongs to the export: big ones are split over several."""
    if is_export(path):
        family = re.sub(r"-[^-]+$", "", path.name)  # instagram-<user>-<date>, without the random ending
        parts = [p for p in path.parent.iterdir() if p.is_dir() and is_export(p) and re.sub(r"-[^-]+$", "", p.name) == family]
        return sorted(set(parts) | {path})
    for depth in ("*", "*/*"):
        parts = sorted(p for p in path.glob(depth) if p.is_dir() and is_export(p))
        if parts:
            return parts
    if any(path.glob("*.zip")):
        sys.exit("That folder only has .zip files in it. Unzip them first, then run this again.")
    sys.exit(f"No Instagram export in {path}\nIt should contain a folder called your_instagram_activity.")


def ask_for_export():
    try:
        answer = input("Drag your unzipped Instagram folder in here and press Enter: ")
    except EOFError:
        sys.exit("Pass the export folder: python build.py \"path/to/export\"")
    return re.sub(r"\\(.)", r"\1", answer.strip()) if sys.platform == "darwin" else answer.strip()


def thumbnails(jobs):
    """Small stills for [source, target, width] jobs, with whatever this computer already has."""
    if not jobs:
        return
    if sys.platform == "win32":
        with tempfile.TemporaryDirectory() as tmp:
            todo = Path(tmp) / "jobs.json"
            todo.write_text(json.dumps([{"source": str(a), "target": str(b), "width": w} for a, b, w in jobs]), encoding="utf-8")
            subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(HERE / "make_thumbs.ps1"), "-Jobs", str(todo)])
    elif sys.platform == "darwin":
        for source, target, width in jobs:
            with tempfile.TemporaryDirectory() as tmp:
                subprocess.run(["qlmanage", "-t", "-s", str(width * 2), "-o", tmp, str(source)], capture_output=True)
                still = next(Path(tmp).glob("*.png"), None)
                if still:
                    subprocess.run(["sips", "-s", "format", "jpeg", "-s", "formatOptions", "78", "--resampleWidth", str(width),
                                    str(still), "--out", str(target)], capture_output=True)
    elif shutil.which("ffmpeg"):
        for source, target, width in jobs:
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(source), "-frames:v", "1", "-vf", f"scale={width}:-2", str(target)])


def finder(roots):
    return lambda uri: next((r / uri for r in roots if (r / uri).is_file()), None)


def favorites(top):
    """Copies the most-sent pictures next to the page, untouched so stickers keep their transparency."""
    folder = ASSETS / "sent"
    folder.mkdir(parents=True, exist_ok=True)
    for old in folder.glob("[0-9]*.*"):
        old.unlink(missing_ok=True)
    for i, row in enumerate(top):
        source = Path(row.pop("path"))
        row["file"] = f"assets/sent/{i:02}{source.suffix.lower() or '.jpg'}"
        shutil.copyfile(source, HERE / row["file"])


def pictures(roots, year, zones, places):
    """Stills of this year's stories, one larger photo per time zone, and the profile picture."""
    find = finder(roots)
    wall = ASSETS / "stories"
    wall.mkdir(parents=True, exist_ok=True)
    for old in [*wall.glob("[0-9]*.jpg"), *ASSETS.glob("zone-*.jpg"), ASSETS / "avatar.jpg"]:
        old.unlink(missing_ok=True)

    stories = analyze.story_list(roots, year)
    jobs = [(find(s["uri"]), wall / f"{i:03}.jpg", 270) for i, s in enumerate(stories)]
    for z, row in enumerate(zones):
        inside = [i for i, s in enumerate(stories) if analyze.zone(analyze.when(s))[1] == row["label"]]
        photos = [i for i in inside if not stories[i]["uri"].endswith(".mp4")] or inside
        pick = places.get(row["label"], {}).get("story", photos[len(photos) // 2] if photos else None)
        if pick is not None and pick < len(stories):
            jobs.append((find(stories[pick]["uri"]), ASSETS / f"zone-{z}.jpg", 720))
    profile = analyze.load(roots, "your_instagram_activity/media/profile_photos.json")
    if profile:
        jobs.append((find(profile[0]["uri"]), ASSETS / "avatar.jpg", 240))
    thumbnails([j for j in jobs if j[0]])

    for z, row in enumerate(zones):
        row["photo"] = (ASSETS / f"zone-{z}.jpg").exists()
    return [i for i in range(len(stories)) if (wall / f"{i:03}.jpg").exists()]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("export", nargs="?", help="your unzipped Instagram folder")
    ap.add_argument("--no-open", action="store_true", help="don't open the page when it's done")
    args = ap.parse_args()
    sys.stdout.reconfigure(errors="replace")  # some consoles can't show every name
    sys.stderr.reconfigure(errors="replace")

    settings_file = HERE / "settings.json"
    try:
        settings = json.loads(settings_file.read_text(encoding="utf-8")) if settings_file.exists() else {}
    except json.JSONDecodeError as e:
        sys.exit(f"settings.json has a typo on line {e.lineno}: {e.msg}")
    roots = find_export(Path((args.export or ask_for_export()).strip("\"' ")).expanduser().resolve())
    print("Reading", ", ".join(r.name for r in roots))

    gc.disable()  # millions of small dicts and no cycles: collection passes only cost time
    analyze.set_zones(settings.get("time_zones", []), settings.get("home_label") or "Home")
    threads, rows = analyze.read_messages(roots)
    if not rows:
        if any(next(r.glob("your_instagram_activity/messages/inbox/*/message_1.html"), None) for r in roots):
            sys.exit("This export is in HTML format. Request it again from Instagram and choose JSON.")
        sys.exit("No messages in this export. When you request it, include messages and choose JSON.")
    me = settings.get("sender_name") or analyze.whose(threads, roots)
    year = settings.get("year") or analyze.which_year(rows)
    print(f"Weighing {year} for {me}")

    data = {"year": year, "name": settings.get("name") or me,
            "msg": analyze.message_stats(threads, rows, me, year, settings.get("hide_words")),
            "act": analyze.activity_stats(roots, year), "timeNote": settings.get("time_note") or ""}
    data["msg"].pop("_check")

    places = settings.get("places", {})
    order = list(places)
    labels = sorted(data["msg"].pop("zones").items(), key=lambda z: (order.index(z[0]) if z[0] in order else len(order), -z[1]))
    data["zones"] = [{"label": k, "n": n, "caption": places.get(k, {}).get("caption", "")} for k, n in labels]
    print("Finding the pictures you sent most")
    data["sent"] = analyze.sent_pictures(threads, rows, me, year, finder(roots))
    favorites(data["sent"]["top"])
    print("Making pictures")
    data["wall"] = pictures(roots, year, data["zones"], places)

    text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    (HERE / "data.js").write_text(f"window.DATA = {text};\n", encoding="utf-8")
    print(f"Done: {data['msg']['total']:,} messages, {len(data['wall'])} story pictures.\nOpen {HERE / 'index.html'}")
    if not args.no_open:
        webbrowser.open((HERE / "index.html").as_uri())


if __name__ == "__main__":
    main()
