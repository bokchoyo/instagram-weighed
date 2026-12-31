"""Turns an Instagram JSON export into the numbers behind the page. Used by build.py.

Standard library only, nothing leaves this machine. Counting rules:
  * a "message" is anything a person sent. "Liked a message" / "Reacted X to your message"
    notices are counted as reactions instead, and group/call/theme notices are left out.
  * a DM is a two-person thread; everything else is a group chat.
  * the export only stores UTC, so clock times use this computer's time zone unless
    settings.json lists others.
"""

from __future__ import annotations

import glob
import hashlib
import json
import math
import os
import re
import statistics as st
import struct
import zlib
from bisect import bisect_right
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from datetime import date, datetime, timedelta, timezone
from itertools import accumulate

UTC = timezone.utc

# Filled in by set_zones(): when each time zone starts, and (hours from UTC or None for this computer's own, label).
_STARTS, _ZONES, _HOME = [], [], [(None, "Home")]
EPOCH = datetime(1970, 1, 1)

REACTION_NOTICE = re.compile(r"^(Reacted .{1,14} to (your|a|their) message ?|Liked a message|.{1,60} liked a message)$")
CALL_NOTICE = re.compile(r"^((Audio call|Video chat) ended|You missed an? (audio call|video chat)|.{1,60} (started an? (audio call|video chat)|missed an? (audio call|video chat)|missed your (audio call|video chat)))\.?$")
GROUP_NOTICE = re.compile(
    r"^.{1,60} (named the group .*|added .* to the group\.?|left the group\.?|removed .* from the group\.?|created the group\.?"
    r"|changed the (theme|group photo|chat theme).*|set (your|the|their|his|her|its) (own )?nickname.*|cleared .* nickname.*"
    r"|joined the group.*|pinned a message.*|unpinned a message.*|made .* an? admin.*|turned (on|off) .*|changed the group.*"
    r"|removed .* as (a group )?admin.*|updated the group.*)$", re.S)
GROUP_HINT = re.compile(r" (?:named|added|left|removed|created|changed|set|cleared|joined|pinned|unpinned|made|turned|updated) ")
ATTACH_NOTICE = re.compile(r"^.{1,60} sent an attachment\.$")
EMOJI = re.compile(
    "(?:[\U0001F1E6-\U0001F1FF]{2})|(?:[\U0001F300-\U0001FAFF\u2600-\u27BF\u2B50\u2B55\u203C\u2049\u2934\u2935\u3030\u303D]"
    "[\uFE0F\U0001F3FB-\U0001F3FF]*(?:\u200D[\U0001F300-\U0001FAFF\u2600-\u27BF][\uFE0F\U0001F3FB-\U0001F3FF]*)*)")
WORD = re.compile(r"[a-z][a-z']*[a-z]|[a-z]")
URL = re.compile(r"https?://\S+")
STOP = set("""a about above after again all also am an and any are aren't as at be because been before being below between both but by
can can't cant cannot could couldn't did didn't didnt do does doesn't doesnt doing don't dont down during each few for from further get
gets getting go goes going gonna gna got had has hasn't have haven't having he her here hers him himself his how i i'd i'll i'm i've ill
im ima if in into is isn't isnt it it's its itself ive just js let let's lets like ll m me might more most my myself no nor not now of
off on once one only or other our out over own re really s said same say says see she should so some still such t than that that's thats
the their them then there there's theres these they they're theyre this those through to too u under until up ur us very was wasn't wasnt
we we're well were what what's whats when where which while who why will with won't would wouldn't wouldnt y yeah yes you you'll you're
you've your youre yours r n d o e b c k p w x rn cuz bc abt smth sm tho though much even make made think know want need good time right
back way day people thing things something anything someone everyone take come came look lot kinda actually ok okay oh maybe already
edited""".split())
# Left out of the public-facing word lists.
HIDE = re.compile(r"nig|fag|retard|rape|porn|cunt|\bdih|dick|cock|pussy|penis|\bcum|sex|horny|goon|\bkms|\bkys|suicid|\bhoe|whore|slut|bitch|fuck|shit|\bass\b|\bshi\b|\btit|boob", re.I)


def fx(s):
    """The export stores UTF-8 bytes as latin-1 characters; undo that."""
    if not isinstance(s, str) or s.isascii():
        return s
    try:
        return s.encode("latin1").decode("utf8")
    except (UnicodeEncodeError, UnicodeDecodeError):
        return s


def set_zones(points, home_label="Home"):
    _STARTS.clear(), _ZONES.clear()
    _HOME[0] = (None, home_label)
    for p in sorted(points, key=lambda p: p["from"]):
        offset = p.get("utc_offset", "home")
        _STARTS.append(datetime.fromisoformat(p["from"]).replace(tzinfo=UTC).timestamp())
        _ZONES.append((None if offset == "home" else offset, p.get("label") or home_label))


def zone(ts):
    i = bisect_right(_STARTS, ts) - 1
    return _ZONES[i] if i >= 0 else _HOME[0]


def local(ts):
    """Naive local datetime for a UTC epoch."""
    offset = zone(ts)[0]
    return datetime.fromtimestamp(ts) if offset is None else EPOCH + timedelta(seconds=ts + offset * 3600)


def load(roots, rel):
    """All entries of a list file. Big exports come in several folders and numbered files, so join whatever matches."""
    out = []
    for root in roots:
        for path in sorted(glob.glob(os.path.join(glob.escape(root), *rel.split("/")))):
            with open(path, encoding="utf-8") as f:
                data = json.load(f)
            if isinstance(data, dict):  # some files wrap their list: {"ig_stories": [...]}
                data = next((v for v in data.values() if isinstance(v, list) and v), [])
            out += data
    return out


def when(item):
    """Timestamp of an entry, in any of the layouts Instagram uses."""
    if item.get("timestamp") or item.get("creation_timestamp"):
        return item.get("timestamp") or item["creation_timestamp"]
    for e in item.get("string_list_data") or []:
        if e.get("timestamp"):
            return e["timestamp"]
    for e in (item.get("string_map_data") or {}).values():
        if e.get("timestamp"):
            return e["timestamp"]
    return 0


def owner(item):
    user = name = None
    for lv in item.get("label_values", []):
        if lv.get("title") == "Owner":
            for d in lv["dict"]:
                for e in d["dict"]:
                    if e["label"] == "Username":
                        user = e["value"]
                    elif e["label"] == "Name":
                        name = fx(e["value"])
    return user or fx(item.get("title") or "") or None, name


def hashtags(item):
    return {fx(e["value"]).lower() for lv in item.get("label_values", []) if lv.get("title") == "Hashtags"
            for d in lv["dict"] for e in d["dict"]}


def streaks(days):
    """All runs of consecutive dates as (length, start, end)."""
    out, days = [], sorted(days)
    if not days:
        return out
    start = prev = days[0]
    for d in days[1:]:
        if d != prev + timedelta(days=1):
            out.append(((prev - start).days + 1, start, prev))
            start = d
        prev = d
    out.append(((prev - start).days + 1, start, prev))
    return out


def top(counter, n):
    return [[k, v] for k, v in counter.most_common(n)]


def mid(xs, digits=None):
    return round(st.median(xs), digits) if xs else None


def kind_of(m):
    text = m.get("content")
    if text is not None:
        if "message" in text and REACTION_NOTICE.match(text):
            return "reaction"
        if "call_duration" in m or ("audio call" in text or "video chat" in text) and CALL_NOTICE.match(text):
            return "call"
        if "share" not in m and len(text) < 200 and GROUP_HINT.search(text) and GROUP_NOTICE.match(text):
            return "notice"
    if "photos" in m:
        return "photo"
    if "videos" in m:
        return "video"
    if "audio_files" in m:
        return "voice"
    if "gifs" in m:
        return "gif"
    if "files" in m:
        return "file"
    if "share" in m:
        link = (m["share"].get("link") or "").lower()
        if "giphy.com" in link or "tenor.co" in link:
            return "gif"
        if "instagram.com/reel" in link:
            return "reel"
        if "instagram.com/stories" in link:
            return "story"
        if "instagram.com/p/" in link:
            return "post"
        if "instagram.com/_u" in link:
            return "profile"
        if text and not ATTACH_NOTICE.match(text):
            return "text"  # typed message that happens to hold a link
        return "share"
    if text is None:
        return "vanished"
    if ATTACH_NOTICE.match(text):
        return "share"
    return "text"


def read_thread(job):
    """Parse one thread folder. Runs in a worker process."""
    t, files = job
    info, rows = None, []
    for path in files:
        with open(path, encoding="utf-8") as fh:
            j = json.load(fh)
        size = len(j["participants"])
        info = {"title": fx(j["title"]), "size": size, "group": size > 2 or "joinable_mode" in j,
                "who": sorted({fx(p["name"]) for p in j["participants"]})}
        for m in j["messages"]:
            m.pop("is_geoblocked_for_viewer", None)
            m.pop("is_unsent_image_by_messenger_kid_parent", None)
            m["t"] = t
            m["sender_name"] = fx(m["sender_name"])
            if "content" in m:
                m["content"] = fx(m["content"])
            for r in m.get("reactions", []):
                r["reaction"], r["actor"] = fx(r["reaction"]), fx(r["actor"])
            if "share" in m:
                m["share"] = {k: fx(v) for k, v in m["share"].items()}
            m["k"] = kind_of(m)
            m["ts"] = m["timestamp_ms"] / 1000
            rows.append(m)
    return t, info, rows


def read_messages(roots):
    files = defaultdict(list)
    for root in roots:
        for box in ("inbox", "hidden_threads"):
            for path in glob.glob(os.path.join(glob.escape(root), "your_instagram_activity", "messages", box, "*", "message*.json")):
                files[os.path.basename(os.path.dirname(path))].append(path)
    # Biggest threads first so one huge chat doesn't hold up the pool at the end.
    jobs = sorted(files.items(), key=lambda j: -sum(os.path.getsize(p) for p in j[1]))
    threads, rows = {}, []
    with ProcessPoolExecutor(max_workers=min(4, os.cpu_count() or 1)) as pool:
        for t, info, part in pool.map(read_thread, jobs, chunksize=4):
            if info:
                threads[t] = info
                rows += part
    rows.sort(key=lambda m: m["ts"])
    return threads, rows


def whose(threads, roots):
    """The owner is the one person who is in every chat; the profile name settles a tie."""
    seen = Counter(name for info in threads.values() for name in info["who"])
    profile = load(roots, "personal_information/personal_information/personal_information.json")
    listed = {fx(v.get("value")) for p in profile for v in p.get("string_map_data", {}).values()}
    return max(seen, key=lambda name: (seen[name], name in listed), default=None)


def which_year(rows):
    """The year of the last message, or the year before if the export was made early in January or February."""
    year = local(rows[-1]["ts"] - 45 * 86400).year
    return year if any(local(m["ts"]).year == year for m in rows) else local(rows[-1]["ts"]).year


def message_stats(threads, rows, me, year, hide=None):
    y0 = date(year, 1, 1)
    msgs, prev_total, prev_sent, prev_by_thread = [], 0, 0, Counter()
    first_seen, both_days = {}, defaultdict(lambda: (set(), set()))
    calls, reaction_notices, notices = [], 0, 0
    for m in rows:
        loc = m["loc"] = local(m["ts"])
        k = m["k"]
        if k == "reaction":
            reaction_notices += loc.year == year
            continue
        if k == "notice":
            notices += loc.year == year
            continue
        if k == "call":
            if loc.year == year and "call_duration" in m:
                calls.append(m)
            continue
        mine = m["sender_name"] == me
        first_seen.setdefault(m["t"], loc)
        both_days[m["t"]][0 if mine else 1].add(loc.date())
        if loc.year == year:
            msgs.append(m)
        elif loc.year == year - 1:
            prev_total += 1
            prev_sent += mine
            prev_by_thread[m["t"]] += 1

    if not msgs or all(m["sender_name"] != me for m in msgs):
        raise SystemExit(f"No messages sent by {me!r} in {year}. Check the name and year in settings.json.")
    # How far back the export goes decides which comparisons are fair.
    begins = rows[0]["loc"].date()
    has_prev = begins <= date(year - 1, 1, 31)
    has_history = begins <= y0 - timedelta(days=90)
    first_day = y0 if begins <= y0 + timedelta(days=7) else begins

    title = lambda t: threads[t]["title"]
    anon = lambda t: title(t) in ("Instagram User", "")
    sent = [m for m in msgs if m["sender_name"] == me]
    recv = [m for m in msgs if m["sender_name"] != me]
    last_day = msgs[-1]["loc"].date()
    span = (last_day - y0).days + 1  # length of the day grid, from January 1
    n_days = (last_day - first_day).days + 1

    # ---- calendar, clock -------------------------------------------------
    by_day, by_day_sent = Counter(), Counter()
    clock = [[0] * 24 for _ in range(7)]
    by_month = [[0, 0] for _ in range(12)]
    per_minute = Counter()
    for m in msgs:
        d = m["loc"].date()
        by_day[d] += 1
        mine = m["sender_name"] == me
        by_month[d.month - 1][0 if mine else 1] += 1
        if mine:
            by_day_sent[d] += 1
            clock[d.weekday()][m["loc"].hour] += 1
            per_minute[m["loc"].replace(second=0, microsecond=0)] += 1
    day_series = [by_day[y0 + timedelta(days=i)] if y0 + timedelta(days=i) >= first_day else None for i in range(span)]
    my_day, my_day_n = by_day_sent.most_common(1)[0]
    busiest, busiest_n = by_day.most_common(1)[0]
    b_threads = Counter(m["t"] for m in msgs if m["loc"].date() == busiest)
    quiet = min((first_day + timedelta(days=i) for i in range(max(1, n_days - 1))), key=lambda d: by_day[d])
    hours = [sum(clock[w][h] for w in range(7)) for h in range(24)]
    late = sum(hours[0:5])
    gap = max(((b["ts"] - a["ts"], a, b) for a, b in zip(sent, sent[1:])), key=lambda g: g[0], default=(0, sent[0], sent[0]))
    # Longest quiet stretch in each noon-to-noon window, as a rough stand-in for sleep.
    nights = defaultdict(list)
    for m in sent:
        nights[(m["loc"] - timedelta(hours=12)).date()].append(m["loc"])
    beds, wakes = [], []
    for ds, xs in nights.items():
        if len(xs) < 10:
            continue
        a, b = max(zip(xs, xs[1:]), key=lambda p: p[1] - p[0])
        if timedelta(hours=3) <= b - a <= timedelta(hours=13):
            noon = datetime(ds.year, ds.month, ds.day, 12)
            beds.append((a - noon).total_seconds() / 3600)
            wakes.append((b - noon).total_seconds() / 3600)

    # ---- people ----------------------------------------------------------
    per = defaultdict(lambda: {"n": 0, "sent": 0, "rs": 0, "rr": 0, "ps": 0, "pr": 0, "months": [0] * 12,
                               "hours": [0] * 24, "senders": Counter()})
    for m in msgs:
        p, mine = per[m["t"]], m["sender_name"] == me
        p["n"] += 1
        p["sent"] += mine
        p["months"][m["loc"].month - 1] += 1
        p["hours"][m["loc"].hour] += 1
        p["senders"][m["sender_name"]] += 1
        if m["k"] == "reel":
            p["rs" if mine else "rr"] += 1
        if m["k"] == "photo":
            p["ps" if mine else "pr"] += len(m["photos"])
    dms = sorted((t for t in per if not threads[t]["group"]), key=lambda t: -per[t]["n"])
    groups = sorted((t for t in per if threads[t]["group"]), key=lambda t: -per[t]["n"])

    replies, starts, convo = defaultdict(lambda: ([], [])), defaultdict(lambda: [0, 0]), {}
    all_mine, all_theirs = [], []
    run_best, runs = (0, None, None), []
    by_thread = defaultdict(list)
    for m in msgs:
        by_thread[m["t"]].append(m)
    for t in dms:
        xs = by_thread[t]
        run = 0
        for i, m in enumerate(xs):
            mine = m["sender_name"] == me
            if i == 0 or m["ts"] - xs[i - 1]["ts"] > 6 * 3600:
                starts[t][0 if mine else 1] += 1
            if i:
                a = xs[i - 1]
                if (a["sender_name"] == me) != mine and m["ts"] - a["ts"] <= 12 * 3600:
                    replies[t][0 if mine else 1].append(m["ts"] - a["ts"])
            if mine:
                run += 1
                if run > run_best[0]:
                    run_best = (run, t, m["loc"].date())
            else:
                if run:
                    runs.append(run)
                run = 0
        all_mine += replies[t][0]
        all_theirs += replies[t][1]

    def person(t):
        p = per[t]
        mine_d, their_d = both_days[t]
        ss = [s for s in streaks(mine_d & their_d) if s[2] >= y0]
        best = max(ss, key=lambda s: s[0]) if ss else (0, None, None)
        rm, rt = replies[t]
        return {"name": title(t), "n": p["n"], "sent": p["sent"], "recv": p["n"] - p["sent"], "prev": prev_by_thread[t],
                "months": p["months"], "hours": p["hours"], "streak": best[0], "s0": str(best[1]), "s1": str(best[2]),
                "live": best[2] is not None and best[2] >= last_day - timedelta(days=1),
                "days": len({m["loc"].date() for m in by_thread[t]}),
                "rs": p["rs"], "rr": p["rr"], "ps": p["ps"], "pr": p["pr"],
                "myReply": mid(rm), "theirReply": mid(rt),
                "startMe": starts[t][0], "startThem": starts[t][1], "new": first_seen[t].year == year,
                "since": str(first_seen[t].date())}

    named = [t for t in dms if not anon(t)]
    people = [person(t) for t in named[:40]]
    all_people = [person(t) for t in named]
    monthly_top = []
    for mo in range(12):
        rank = sorted(named, key=lambda t: -per[t]["months"][mo])[:5]
        monthly_top.append([[title(t), per[t]["months"][mo]] for t in rank if per[t]["months"][mo]])
    new_dms = [t for t in named if first_seen[t].year == year]
    group_rows = []
    for t in groups[:8]:
        p = per[t]
        rank = [s for s, _ in p["senders"].most_common()]
        group_rows.append({"name": title(t), "n": p["n"], "size": threads[t]["size"], "sent": p["sent"], "prev": prev_by_thread[t],
                           "rank": rank.index(me) + 1 if me in rank else None, "top": top(p["senders"], 3)})

    # ---- what was sent ---------------------------------------------------
    kinds = {"sent": Counter(), "recv": Counter()}
    for m in msgs:
        side = kinds["sent" if m["sender_name"] == me else "recv"]
        side[m["k"]] += len(m["photos"]) if m["k"] == "photo" else len(m["videos"]) if m["k"] == "video" else 1
    reels = [m for m in msgs if m["k"] == "reel"]
    reel_owner = Counter((m["share"].get("original_content_owner") or "").strip() for m in reels)
    reel_owner.pop("", None)
    reel_ids = Counter()
    for m in reels:
        found = re.search(r"/reels?/([^/?]+)", m["share"]["link"])
        if found and m["sender_name"] == me:
            reel_ids[found.group(1)] += 1
    reel_months = [[0, 0] for _ in range(12)]
    reel_hours = [0] * 24
    for m in reels:
        reel_months[m["loc"].month - 1][0 if m["sender_name"] == me else 1] += 1
        reel_hours[m["loc"].hour] += 1
    photo_day = Counter(m["loc"].date() for m in msgs if m["k"] == "photo" for _ in m["photos"])

    # ---- words -----------------------------------------------------------
    mine_w, their_w, emo, laugh = Counter(), Counter(), Counter(), Counter()
    n_words = caps = edited = questions = texts = chars = 0
    longest = (0, None, None)
    skip = {w.lower() for w in hide or []}
    phrases = Counter()
    laughs = {"lol": r"\b(lo+l+|lolol\w*)\b", "lmao": r"\b(lma+o+|lmfa+o+)\b", "haha": r"\b(ha){2,}h?\b|\bhehe\w*\b|\bheh\b",
              }
    laughs = {k: re.compile(rx) for k, rx in laughs.items()}
    for m in msgs:
        text = m.get("content")
        if m["k"] != "text" or not text:
            continue
        clean = URL.sub(" ", text.replace("\u2019", "'"))
        is_mine = m["sender_name"] == me
        if clean.endswith("(edited)"):
            clean = clean[:-8]
            edited += is_mine
        low = clean.lower()
        toks = WORD.findall(low)
        (mine_w if is_mine else their_w).update(toks)
        if not is_mine:
            continue
        texts += 1
        w = len(clean.split())
        n_words += w
        chars += len(clean)
        questions += "?" in clean
        letters = [c for c in clean if c.isalpha() and c.isascii()]
        caps += len(letters) >= 2 and all(c.isupper() for c in letters)
        emo.update(EMOJI.findall(clean.replace("\uFE0F", "")))
        for k, rx in laughs.items():
            if rx.search(low):
                laugh[k] += 1
        for e in "💀😭😂":
            if e in clean:
                laugh[e] += 1
        if w > longest[0]:
            longest = (w, m["loc"].date(), m["t"])
        s = " ".join(clean.lower().split()).strip(" .!?")
        if 1 < len(s.split()) <= 4 and not HIDE.search(s):
            phrases[s] += 1
    ok = lambda w: len(w) > 1 and w not in STOP and w not in skip and not HIDE.search(w)
    A, B = max(1, sum(mine_w.values())), max(1, sum(their_w.values()))
    often = max(8, min(150, round(A * 0.0004)))  # how many uses before a word can count as a habit
    sig = {w: math.log((c + 5) / A) - math.log((their_w[w] + 5) / B) for w, c in mine_w.items() if c >= often and ok(w)}
    signature = [[w, mine_w[w], round(math.exp(v), 1)] for w, v in sorted(sig.items(), key=lambda x: -x[1])[:12] if v > 0.4]

    # ---- reactions -------------------------------------------------------
    given, got, got_by, gave_to = Counter(), Counter(), Counter(), Counter()
    best_reacted = (0, None)
    for m in msgs:
        for r in m.get("reactions", []):
            e = r["reaction"].replace("\uFE0F", "")
            if r["actor"] == me:
                given[e] += 1
                if not threads[m["t"]]["group"]:
                    gave_to[title(m["t"])] += 1
            elif m["sender_name"] == me:
                got[e] += 1
                got_by[title(m["t"]) if not threads[m["t"]]["group"] else r["actor"]] += 1
        if m["sender_name"] == me and len(m.get("reactions", [])) > best_reacted[0]:
            best_reacted = (len(m["reactions"]), m)

    # ---- calls -----------------------------------------------------------
    talk = Counter()
    for m in calls:
        talk[m["t"]] += m["call_duration"]
    longest_call = max(calls, key=lambda m: m["call_duration"], default=None)
    answered = [m for m in calls if m["call_duration"] > 0]

    zones = Counter(zone(m["ts"])[1] for m in sent)
    return {
        "total": len(msgs), "sent": len(sent), "recv": len(recv), "prevTotal": prev_total, "prevSent": prev_sent,
        "hasPrev": has_prev, "hasHistory": has_history, "firstDay": str(first_day),
        "days": n_days, "lastDay": str(last_day), "activeDays": len(by_day_sent), "threads": len(dms) + len(groups), "dms": len(dms), "groups": len(groups),
        "dmTotal": sum(per[t]["n"] for t in dms), "groupTotal": sum(per[t]["n"] for t in groups),
        "daySeries": day_series, "months": by_month, "clock": clock, "hours": hours, "late": late,
        "busiest": {"date": str(busiest), "n": busiest_n, "sent": by_day_sent[busiest],
                    "threads": [[title(t), n] for t, n in b_threads.most_common(4)]},
        "myDay": {"date": str(my_day), "n": my_day_n,
                  "to": [[title(t), n] for t, n in Counter(m["t"] for m in sent if m["loc"].date() == my_day).most_common(3)]},
        "quietest": {"date": str(quiet), "n": by_day[quiet]},
        "silence": {"hours": round(gap[0] / 3600, 1), "from": str(gap[1]["loc"])[:16], "to": str(gap[2]["loc"])[:16]},
        "peakMinute": {"n": per_minute.most_common(1)[0][1], "at": str(per_minute.most_common(1)[0][0])[:16]},
        "bed": mid(beds, 2), "wake": mid(wakes, 2), "nights": len(beds), "zones": dict(zones),
        "people": people, "monthlyTop": monthly_top, "groupsTop": group_rows,
        "prevTop": [[title(t), n] for t, n in prev_by_thread.most_common() if not threads[t]["group"] and not anon(t)][:10],
        "newDms": len(new_dms), "newTop": [[title(t), per[t]["n"], str(first_seen[t].date())] for t in new_dms[:6]],
        "newTotal": sum(per[t]["n"] for t in new_dms),
        "streaks": sorted(({k: p[k] for k in ("name", "streak", "s0", "s1", "live")} for p in all_people), key=lambda p: -p["streak"])[:8],
        "reply": {"me": mid(all_mine), "them": mid(all_theirs),
                  "meFast": round(sum(x <= 60 for x in all_mine) / max(1, len(all_mine)), 3), "count": len(all_mine)},
        "starts": [sum(v[0] for v in starts.values()), sum(v[1] for v in starts.values())],
        "run": {"n": run_best[0], "to": title(run_best[1]) if run_best[1] else None, "date": str(run_best[2]), "avg": round(sum(runs) / max(1, len(runs)), 2)},
        "kinds": {k: dict(v) for k, v in kinds.items()},
        "reels": {"sent": sum(m["sender_name"] == me for m in reels), "recv": sum(m["sender_name"] != me for m in reels),
                  "months": reel_months, "hours": reel_hours, "owners": top(reel_owner, 8), "repeat": (reel_ids.most_common(1) or [("", 0)])[0],
                  "prev": sum(m["k"] == "reel" and m["loc"].year == year - 1 for m in rows),
                  "partners": [[p["name"], p["rs"], p["rr"]] for p in sorted(all_people, key=lambda p: -(p["rs"] + p["rr"]))[:8]]},
        "photos": {"partners": [[p["name"], p["ps"], p["pr"]] for p in sorted(all_people, key=lambda p: -(p["ps"] + p["pr"]))[:6]],
                   "peak": [[str(d), n] for d, n in photo_day.most_common(1)]},
        "words": {"total": n_words, "unique": len(mine_w), "texts": texts, "avg": round(n_words / max(1, texts), 2), "chars": chars,
                  "caps": caps, "edited": edited, "questions": questions, "longest": [longest[0], str(longest[1]), title(longest[2]) if longest[2] else None],
                  "top": [[w, c] for w, c in mine_w.most_common(400) if ok(w)][:40], "signature": signature,
                  "phrases": top(phrases, 25), "emoji": top(emo, 24), "emojiTotal": sum(emo.values()), "laugh": top(laugh, 8)},
        "reactions": {"given": sum(given.values()), "got": sum(got.values()), "givenTop": top(given, 8), "gotTop": top(got, 8),
                      "gotBy": top(got_by, 6), "gaveTo": top(gave_to, 6), "best": best_reacted[0]},
        "calls": {"hours": round(sum(m["call_duration"] for m in calls) / 3600, 1), "answered": len(answered),
                  "missed": sum("missed" in m.get("content", "") for m in calls),
                  "longest": longest_call and [round(longest_call["call_duration"] / 60), title(longest_call["t"]), str(longest_call["loc"].date())],
                  "top": [[title(t), round(s / 3600, 1), threads[t]["group"]] for t, s in talk.most_common(6)]},
        "_check": {"reactionNotices": reaction_notices, "notices": notices, "calls": len(calls),
                   "raw": sum(m["loc"].year == year for m in rows), "bestReacted": (best_reacted[1] or {}).get("content")},
    }


def sticker_size(data):
    """Width of a sticker (Instagram saves them as small square PNGs with transparency), or None for any other picture."""
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        return None
    w, h, depth, color, _, _, interlaced = struct.unpack(">IIBBBBB", data[16:29])
    return w if w == h and 64 <= w <= 640 and (depth, color, interlaced) == (8, 6, 0) else None


def look(data):
    """What a sticker looks like: a 32 x 32 grid of its pixels, with see-through ones counted as empty."""
    w, i, packed = sticker_size(data), 8, []
    while i < len(data):
        n = int.from_bytes(data[i:i + 4], "big")
        if data[i + 4:i + 8] == b"IDAT":
            packed.append(data[i + 8:i + 8 + n])
        i += 12 + n
    raw, size = zlib.decompress(b"".join(packed)), w * 4
    at = [w * (2 * k + 1) // 64 for k in range(32)]
    rows, above, out = set(at), bytes(size), []
    for y in range(at[-1] + 1):  # each PNG row is stored as a difference from its neighbours
        start = y * (size + 1)
        kind, row = raw[start], bytearray(raw[start + 1:start + 1 + size])
        if kind == 1:
            for c in range(4):
                row[c::4] = bytes([v & 255 for v in accumulate(row[c::4])])
        elif kind == 2:
            row = bytearray([(a + b) & 255 for a, b in zip(row, above)])
        elif kind == 3:
            for x in range(size):
                row[x] = (row[x] + ((row[x - 4] if x > 3 else 0) + above[x] >> 1)) & 255
        elif kind == 4:
            for c in range(4):
                left = corner = 0
                line = []
                for v, up in zip(row[c::4], above[c::4]):
                    pa, pb = up - corner, left - corner
                    pc = abs(pa + pb)
                    pa, pb = abs(pa), abs(pb)
                    left = (v + (left if pa <= pb and pa <= pc else up if pb <= pc else corner)) & 255
                    corner = up
                    line.append(left)
                row[c::4] = bytes(line)
        above = row
        if y in rows:
            for x in at:
                r, g, b, a = row[x * 4:x * 4 + 4]
                out += (r * a // 255, g * a // 255, b * a // 255, a)
    return bytes(out)


def look_at(path):
    """Runs in a worker process. A damaged file just doesn't get matched with others."""
    try:
        with open(path, "rb") as f:
            return look(f.read())
    except (OSError, zlib.error, struct.error, IndexError, ValueError):
        return None


def sent_pictures(threads, rows, me, year, find, n=10):
    """The pictures sent most often. Instagram re-saves stickers now and then, so those are matched by how they look."""
    copies, sticker, where = defaultdict(list), {}, {}
    for m in rows:
        if m["k"] != "photo" or m["sender_name"] != me or m["loc"].year != year:
            continue
        for p in m["photos"]:
            path = find(p["uri"])
            if not path:
                continue
            with open(path, "rb") as f:
                data = f.read()
            key = hashlib.md5(data).digest()
            copies[key].append(m)
            if key not in where:
                where[key], sticker[key] = str(path), sticker_size(data)
    order = sorted(copies, key=lambda k: -len(copies[k]))
    drawn = [k for k in order if sticker[k]]
    looks = {}
    if len(drawn) > 1:
        with ProcessPoolExecutor(max_workers=min(4, os.cpu_count() or 1)) as pool:
            looks = dict(zip(drawn, pool.map(look_at, [where[k] for k in drawn], chunksize=4)))
    same = lambda a, b: sum(abs(x - y) for x, y in zip(a, b)) < 0.5 * len(a)
    groups = []
    for k in order:
        twin = next((g for g in groups if looks.get(k) and looks.get(g[0]) and same(looks[k], looks[g[0]])), None)
        if twin:
            twin.append(k)
        else:
            groups.append([k])
    found = []
    for g in groups:
        ms = sorted((m for k in g for m in copies[k]), key=lambda m: m["ts"])
        found.append((ms, g))
    found.sort(key=lambda x: -len(x[0]))
    top_rows = []
    for ms, g in found[:n]:
        if len(ms) < 2:
            break
        to = Counter(m["t"] for m in ms)
        best, times = to.most_common(1)[0]
        top_rows.append({"n": len(ms), "chats": len(to), "to": [threads[best]["title"], times], "sticker": bool(sticker[g[0]]),
                         "from": str(ms[0]["loc"].date()), "until": str(ms[-1]["loc"].date()), "path": where[g[0]]})
    return {"sent": sum(map(len, copies.values())), "stickers": sum(len(copies[k]) for k in drawn),
            "kinds": sum(bool(sticker[g[0]]) for g in groups), "top": top_rows}


def story_list(roots, year):
    """This year's stories, oldest first."""
    return sorted((x for x in load(roots, "your_instagram_activity/media/stories.json") if local(when(x)).year == year), key=when)


def activity_stats(roots, year):
    A = "your_instagram_activity/"
    yr = lambda ts: ts > 0 and local(ts).year == year
    mo = lambda ts: local(ts).month - 1

    def ranked(rel, n=8):
        items = [x for x in load(roots, rel) if yr(when(x))]
        names, c, months = {}, Counter(), [0] * 12
        for x in items:
            u, nm = owner(x)
            months[mo(when(x))] += 1
            if u:
                c[u] += 1
                names[u] = nm
        return items, {"n": len(items), "accounts": len(c), "months": months, "top": [[u, k, names[u]] for u, k in c.most_common(n)]}

    is_reel = lambda x: "/reel/" in json.dumps((x.get("label_values") or [x.get("string_map_data")])[:1])
    _, likes = ranked(A + "likes/liked_posts.json")
    _, story_likes = ranked(A + "story_interactions/story_likes.json")
    saved_items, saved = ranked(A + "saved/saved_posts.json")
    saved["reels"] = sum(is_reel(x) for x in saved_items)
    saved["tags"] = top(Counter(t for x in saved_items for t in hashtags(x)), 40)
    comments = [x for x in load(roots, A + "comments/post_comments*.json") if yr(when(x))]
    c_to = Counter(v for v in (x.get("string_map_data", {}).get("Media Owner", {}).get("value") for x in comments) if v)
    comment_likes = sum(yr(when(x)) for x in load(roots, A + "likes/liked_comments.json"))
    polls = sum(yr(when(x)) for x in load(roots, A + "story_interactions/polls.json"))

    handle = lambda x: (x.get("string_list_data") or [{}])[0].get("value") or x.get("title")
    people = "connections/followers_and_following/"
    fol = [(when(x), handle(x)) for x in load(roots, people + "followers_*.json")]
    fng = [(when(x), handle(x)) for x in load(roots, people + "following.json")]
    fs, gs = {u for _, u in fol}, {u for _, u in fng}
    fm, gm, fd = [0] * 12, [0] * 12, Counter()
    for t, _ in fol:
        if yr(t):
            fm[mo(t)] += 1
            fd[local(t).date()] += 1
    for t, _ in fng:
        if yr(t):
            gm[mo(t)] += 1

    stories = story_list(roots, year)
    sm = [0] * 12
    for s in stories:
        sm[mo(when(s))] += 1
    posts = sum(yr(when(x) or max((when(m) for m in x.get("media", [])), default=0)) for x in load(roots, A + "media/posts*.json"))

    # Instagram names this file "stories viewed", but the entries are reels, for about 30 days.
    seen = [x for x in load(roots, A + "story_interactions/stories_viewed.json") if is_reel(x) and when(x)]
    days, hrs, who, tags = Counter(), [0] * 24, Counter(), Counter()
    for x in seen:
        loc = local(when(x))
        days[loc.date()] += 1
        hrs[loc.hour] += 1
        who[owner(x)[0]] += 1
        tags.update(hashtags(x))
    who.pop(None, None)
    d0, d1 = (min(days), max(days)) if days else (date(year, 1, 1),) * 2
    generic = {"fyp", "viral", "reels", "explore", "foryou", "trending", "explorepage", "trend", "reel", "foryoupage", "fypシ", "relatable", "ad", "instagram", "reelsinstagram", "viralreels", "fy", "1", "2", "4u", "viralvideos", "instagood", "funny", "comedy", "edit", "xyzbca", "tiktok", "video", "love", "archive", "real", "meme", "memes", "reelsvideo", "trendingreels", "exploremore", "viralpost", "fypage", "fypシ゚viral"}
    ads, _ads = ranked("ads_information/ads_and_topics/ads_viewed.json")
    ad_days = {local(when(x)).date() for x in ads}
    lists = max((len(lv.get("vec", [])) for lv in load(roots, "ads_information/instagram_ads_and_businesses/advertisers_using_your_activity_or_information.json")
                 if isinstance(lv, dict)), default=0)
    interests = [lv["value"].replace("The user might be interested in ", "") for x in load(roots, A + "ai/interest_categories.json")
                 for lv in x["label_values"] if lv.get("label") == "Interest"]
    saved["tags"] = [t for t in saved["tags"] if t[0] not in generic][:8]
    return {
        "likes": likes, "storyLikes": story_likes, "saved": saved, "polls": polls, "commentLikes": comment_likes,
        "comments": {"n": len(comments), "top": top(c_to, 6)},
        "followers": {"total": len(fs), "following": len(gs), "mutual": len(fs & gs), "gained": sum(fm), "followed": sum(gm),
                      "months": fm, "fmonths": gm, "peak": [[str(d), n] for d, n in fd.most_common(1)]},
        "stories": {"n": len(stories), "months": sm, "video": sum(s["uri"].endswith(".mp4") for s in stories)}, "posts": posts,
        "feed": {"n": len(seen), "from": str(d0), "to": str(d1), "days": (d1 - d0).days + 1, "peak": [[str(d), n] for d, n in days.most_common(1)],
                 "hours": hrs, "daily": [days[d0 + timedelta(days=i)] for i in range((d1 - d0).days + 1)], "creators": len(who),
                 "top": top(who, 6), "tags": [t for t in top(tags, 90) if t[0] not in generic][:14]},
        "ads": {"n": len(ads), "days": len(ad_days), "top": _ads["top"][:6], "lists": lists, "interests": interests},
    }
