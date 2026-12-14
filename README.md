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
- Demo data so you can try every screen before syncing

History is saved locally on every sync, so it keeps growing past the week the watch holds.

## Run it

1. Close GloryFit on your phone (or turn off its Bluetooth access). The watch only talks to one app at a time.
2. On your Mac, open `index.html` in **Google Chrome**. Safari can't use Bluetooth from web pages.
3. Click **Connect** and pick your T70. It syncs automatically. Sync once a day (every morning works well) so no data gets lost.

### On iPhone
iPhone browsers can't use Bluetooth, except the free **Bluefy** app. Bluefy only works with pages served over HTTPS,
so the app has to be hosted somewhere. GitHub Pages works for public repos (or private repos on a paid GitHub plan).

## Project layout

```
index.html          the app
css/style.css       look and feel
js/core.js          watch protocol, history storage, sleep and health analysis (no UI, testable)
js/charts.js        small SVG charts
js/app.js           Bluetooth connection, syncing, screens
tests/              node tests for core.js   ->   npm test
docs/               Apple Health guide, protocol notes, how the analysis works
```
