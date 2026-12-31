# Instagram, Weighed

A Spotify-Wrapped-style page made from your own Instagram export. Everything runs on your computer and nothing is uploaded.

## 1. Get your export

In Instagram: **Settings → Accounts Center → Your information and permissions → Export your information** (older versions say *Download your information*). Export to your device and choose:

- **Format: JSON.** HTML is the default and won't work.
- **Date range: All time**, or at least from January of last year. That is what the "vs last year" and "new people" slides need.
- Media quality: low is fine.

It can take anywhere from minutes to a couple of days. Unzip every file you get into one folder.

## 2. Build your page

You need [Python](https://www.python.org/downloads/) 3.9 or newer, and nothing else. In this folder, run:

```
python build.py
```

(On a Mac it's `python3 build.py`.) Drag in your unzipped folder, press Enter, and the page opens when it's done. Your name and the year come from the export. After that, just open `index.html`.

Run the same command again whenever you change `settings.json` or get a newer export.

## 3. Optional: settings.json

If the file isn't there (a copy from GitHub leaves it out), create it with just the settings you want, inside `{ }`.

| Setting | What it does |
| --- | --- |
| `name` | Name shown on the page. Empty uses your Instagram display name. |
| `sender_name` | Only if the wrong person was picked: your name exactly as it appears in your chats. |
| `year` | For example `2025`. `null` picks the latest year. |
| `hide_words` | Words to keep off the word slides, like `["word", "other"]`. |
| `time_zones` | Trips. Instagram only stores UTC, so times use this computer's time zone unless you list where you were. |
| `places` | Captions for the time zone slide. `story` picks the photo by number, counting this year's stories from 0. |

A trip to Japan, for example. `from` is in UTC, and `"home"` switches back to this computer's time zone:

```json
"time_zones": [
  { "from": "2026-06-01T12:00", "utc_offset": 9, "label": "Japan" },
  { "from": "2026-06-20T12:00", "utc_offset": "home" }
],
"places": { "Japan": { "caption": "Kyoto and Osaka", "story": 12 } }
```

## If you put it online

Any static host works. Upload `index.html`, `style.css`, `script.js`, `data.js` and the `assets` folder. Don't upload your export.

Think about who can open it first: `data.js` has your friends' names and your chat stats in plain text, and `assets` has your story pictures and the pictures you sent most. **Hide names** only blurs them on screen; anyone with the link can still read the files. Use a host with a password, or share the saved card image instead.

## Good to know

- Slides with nothing to show are left out, so smaller accounts get a shorter deck.
- Stickers count as photos, because that is how Instagram exports them. The most-sent slide says how many there were.
- Story pictures use what is built into Windows and macOS. On Linux, install `ffmpeg` or the page simply goes without them.
- The fonts load from Google Fonts. Offline, plainer ones are used.
