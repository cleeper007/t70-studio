# T70 Studio

A replacement for the GloryFit app, built for my T70 smartwatch (Realtek RTL8763EWE, GloryFit family).
Runs in the browser and talks to the watch directly over Bluetooth.

## What it does

**Today**
- Steps, last night's sleep score, resting heart rate and battery in four rings
- Live heart rate with a chart and heart rate zones
- Blood oxygen spot check
- Send any message to the watch, where it pops up and buzzes
- "Find phone" on the watch makes this screen light up and beep
- Syncs the time automatically

**Sleep**
- Last night's score, time asleep, when you fell asleep and woke up, efficiency
- Stage timeline (deep, light, REM, awake) and a breakdown of each
- Charts over 2 weeks, 1 month or 3 months: time asleep, bedtime, sleep quality

**Trends**
- Plain-English insights comparing this week with last week (sleep amount, bedtime, consistency, sleep score, resting heart rate, steps, blood oxygen)
- Charts for resting heart rate, daily steps and overnight blood oxygen

**Data**
- Sends steps, heart rate, blood oxygen and sleep to **Apple Health** through an iPhone Shortcut ([setup guide](docs/APPLE_HEALTH.md))
- Back up and restore your history
- Saves your history as a file in a folder on your Mac after every sync (plus a dated copy each day)
- Demo data so you can try every screen before syncing

**Desktop**
- Sidebar layout on wide screens, phone layout on small ones
- Keyboard shortcuts: `1`-`4` switch tabs, `C` connects, `S` syncs
- Hover any chart point or bar to see its exact value
- Installs as its own app with a Dock icon, and opens offline

History keeps growing past the week the watch holds: it's saved in the browser and, if you turn it on, in a folder on your Mac.

## Run it

1. Close GloryFit on your phone (or turn off its Bluetooth access). The watch only talks to one app at a time.
2. On your Mac, open `index.html` in **Google Chrome**. Safari can't use Bluetooth from web pages.
3. Click **Connect** and pick your T70. It syncs automatically. Sync once a day (every morning works well) so no data gets lost.

### Install it as a Mac app
1. Open https://cleeper007.github.io/t70-studio/ in Chrome.
2. Click the install icon in the address bar (or **⋮** → **Cast, save, and share** → **Install page as app**).
3. T70 Studio gets its own window and Dock icon.

### Build the Mac app from this repo
Run `mac/install.sh`. It builds `T70 Studio.app` into `~/Applications`, moves the old copy to the Trash and
keeps a single Dock icon in the same spot. Rerun it after every change (bump `version` in `package.json` first).

### Save to a folder on your Mac
Data tab → **Save on this Mac** → **Choose folder**. Every sync writes `t70-studio-data.json` there, plus a copy per day in
`Daily backups`. Pick a folder in iCloud Drive to get the file on your iPhone too. After restarting Chrome, it may ask you
to click **Reconnect folder** once. When the app starts it reads the folder and combines it with what's in the browser,
so nothing is lost if one of them gets cleared.

### On iPhone
iPhone browsers can't use Bluetooth, except the free **Bluefy** app. Bluefy only works with pages served over HTTPS,
so the app has to be hosted somewhere. GitHub Pages works for public repos (or private repos on a paid GitHub plan).

## Project layout

```
index.html          the app
manifest.webmanifest, sw.js, icons/   install as an app + offline
css/style.css       look and feel
js/core.js          watch protocol, history storage, sleep and health analysis (no UI, testable)
js/charts.js        small SVG charts
js/folder.js        saving history to a folder on your computer
js/app.js           Bluetooth connection, syncing, screens
tests/              node tests for core.js   ->   npm test
docs/               Apple Health guide, protocol notes, how the analysis works
mac/                build + install the Mac app (install.sh), Dock pinning, app icon
```
