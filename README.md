# T70 Studio

A replacement for the GloryFit app, built for my T70 smartwatch (Realtek RTL8763EWE, GloryFit family).
It runs in the browser and talks to the watch directly over Bluetooth. No account, no cloud, no ads.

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

The watch only remembers about a week. T70 Studio saves everything it syncs in the browser,
so your history keeps growing for as long as you keep syncing.

## Run it

1. Close GloryFit on your phone (or turn off its Bluetooth access). The watch only talks to one app at a time.
2. On your Mac, open `index.html` in **Google Chrome**. Safari can't use Bluetooth from web pages.
3. Click **Connect** and pick your T70. It syncs automatically. Sync once a day (every morning works well) so no data gets lost.

Keep the folder together: `index.html` loads the files in `css/` and `js/`.

### On iPhone
iPhone browsers can't use Bluetooth, except the free **Bluefy** app. Bluefy only works with pages served over HTTPS,
so the app has to be hosted somewhere. GitHub Pages works for public repos (or private repos on a paid GitHub plan).

## Things to know

- **Sleep stage labels are a best guess.** The watch sends stage codes 1 to 4, and nobody has publicly confirmed which is which.
  The app assumes 1 deep, 2 light, 3 REM, 4 awake. Compare one night with GloryFit, and if it's off, change `STAGES` in `js/core.js`.
- **It hasn't been tested on a real T70 yet.** The commands follow research on sibling GloryFit watches. If something doesn't
  respond, open the Bluetooth log on the Today tab and look at what came back.
- **Not medical advice.** Cheap wrist sensors can be off, especially with a loose band.
- **Your data stays in your browser.** Clearing browser data erases it, so use Back up now and then.

## Safety

The app only asks the browser for the watch's normal command channels (`55FF`, `56FF`) and the standard battery service.
The firmware update services (`D0FF`, `6287`) are deliberately left out, so the browser blocks any access to them.
It never sends the factory reset command.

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

## Credits

Protocol knowledge comes from public community research on GloryFit-family watches, mainly
[Gadgetbridge](https://gadgetbridge.org/gadgets/wearables/gloryfit/)'s GloryFit driver and the
[davidbuzz/RyzeWaveWatch](https://github.com/davidbuzz/RyzeWaveWatch) protocol notes.
This code is an independent implementation and doesn't copy code from either project.

Made for use with my own watch.
