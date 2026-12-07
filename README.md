# CableBox — 2010s cable/satellite box for Fire TV

Channel-surf YouTube like it's 2013. Pick a provider style, press CH+/CH-, open the guide.

## Styles
| Style | Inspired by |
|---|---|
| **Blue Satellite** | DirecTV HD guide (early 2010s) – blue panels, gold highlights, mini-TV top right |
| **Digital Cable** | Comcast X1 (mid 2010s) – dark, thin type, purple accent |
| **Satellite DVR** | Dish Hopper (2012–2016) – white/grey panels, red header |

## Remote controls
| Button | Watching TV | In the Guide |
|---|---|---|
| ▲ / ▼ (or ⏩ / ⏪) | Channel up / down | Move between channels |
| ◀ | Previous channel (like the "Last" button) | Earlier time |
| ▶ | Show info banner | Later time |
| OK (center) | Open the guide | Watch that channel |
| Back | Open the menu | Close guide |
| ☰ Menu | Open the menu | Menu |
| ⏯ | Pause / play | |

## Installing on a Fire Stick (Downloader)
1. Fire TV: Settings → My Fire TV → Developer Options → **Install Unknown Apps** → turn on **Downloader**
   (if Developer Options is hidden: Settings → My Fire TV → About → click the device name 7 times).
2. Open **Downloader**, type the code (or the APK link) and install.
3. Same menu: turn on **CableBox** under Install Unknown Apps, so it can update itself.

32-bit: CableBox has no native code, so the same APK runs on 32-bit and 64-bit Fire TVs (Fire OS 5 and newer).

## Updating
Every time CableBox opens it checks GitHub. If there's a newer version it shows **Update available → Update**,
downloads it and installs over the old one. Your style, channels and settings are kept.
You can also use Menu → Check for Updates.

To publish an update from this PC (after changing files in `www/`), in PowerShell in this folder:
```
.\release.ps1 -Notes "What changed"
```

**Back up `android/keystore/`** — every update must be signed with that same key. If it's lost,
each Fire TV has to uninstall and reinstall once.

## Channels
Menu → **Edit Channels** lets you add/change channels with the remote. Types:
- **videos** – YouTube links or IDs, one per line; they loop on a schedule
- **playlist** – a YouTube playlist link (or a `youtube.com/channel/UC…` link to play that channel's uploads)
- **live** – a YouTube channel ID/link (`UC…`); plays whatever it's streaming live right now
- **mp4** – direct video file links

To change the built-in channel lineup for everyone, edit `www/channels.js` and run `release.ps1`.
(Existing boxes keep their own edited list; use Menu → Reset Channels to Default to pick up the new one.)

## Try it on your PC
```
node serve.js
```
then open http://localhost:8080 (arrow keys, Enter, Esc, number keys). Live channels only work in the Fire TV app.
