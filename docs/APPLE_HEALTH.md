# Sending your data to Apple Health

Web apps can't write to Apple Health directly, so T70 Studio hands the data to an iPhone Shortcut, and the Shortcut logs it.
You build the Shortcut once (about 10 minutes), then each export takes a few seconds.

## Everyday use

1. Sync your watch in T70 Studio.
2. Go to **Data** and tap **Copy new data for Shortcut**.
3. On your iPhone, run the **T70 to Health** Shortcut.

**Using the Mac?** Copy on the Mac, then run the Shortcut on your iPhone right away. Universal Clipboard
(same Apple ID, Bluetooth and Wi-Fi on) passes the copied data to your phone. If that doesn't work, use
**Download as file**, AirDrop the file to your iPhone, and change the Shortcut's first action to read the file instead.

Only data newer than the last export is included, and the current, unfinished hour of steps is held back, so nothing
gets logged twice. **Re-export everything** ignores that, so only use it if Health got wiped.

## What the copied data looks like

```json
{
  "app": "T70 Studio",
  "format": 1,
  "exportedAt": "2026-12-14 08:05",
  "steps":     [{ "start": "2026-12-14 07:00", "end": "2026-12-14 08:00", "value": 812 }],
  "heartRate": [{ "date": "2026-12-14 07:10", "value": 64 }],
  "oxygen":    [{ "date": "2026-12-14 03:20", "value": 97 }],
  "sleep":     [{ "start": "2026-12-13 23:40", "end": "2026-12-14 00:30", "stage": "light", "health": "Core" }]
}
```

## Building the Shortcut

Open the **Shortcuts** app on your iPhone, tap **+**, name it **T70 to Health**, and add these actions in order.
The first time it runs, iPhone will ask for permission to write to Health. Allow each type.

**1. Read the data**
- **Get Clipboard**
- **Get Dictionary from Input** (input: Clipboard)

**2. Steps**
- **Get Dictionary Value**: get **Value** for key `steps` in **Dictionary**
- **Repeat with Each** item in **Dictionary Value**
  - **Get Dictionary Value**: `value` in **Repeat Item**, then add **Log Health Sample**:
    - Type: **Steps**, Value: the `value` you just got
    - Date: `start` of **Repeat Item**, End Date: `end` of **Repeat Item**
      (tap the field, pick **Repeat Item**, then pick the key)
- **End Repeat**

**3. Heart rate**
- **Get Dictionary Value**: `heartRate` in **Dictionary**
- **Repeat with Each** item
  - **Log Health Sample**: Type **Heart Rate**, Value: `value` of Repeat Item, Unit **count/min**, Date: `date` of Repeat Item
- **End Repeat**

**4. Blood oxygen**
- **Get Dictionary Value**: `oxygen` in **Dictionary**
- **Repeat with Each** item
  - **Log Health Sample**: Type **Oxygen Saturation**, Value: `value` of Repeat Item, Unit **%**, Date: `date` of Repeat Item
- **End Repeat**

**5. Sleep**
- **Get Dictionary Value**: `sleep` in **Dictionary**
- **Repeat with Each** item
  - **Log Health Sample**: Type **Sleep Analysis**, Value: `health` of Repeat Item, Date: `start`, End Date: `end`
- **End Repeat**

If your iPhone's sleep options don't include Core, Deep, REM and Awake, set the value to **Asleep** instead.
You can wrap the action in **If** `stage` **is not** `awake` so awake time isn't counted as sleep.

**6. Done**
- **Show Notification**: "Sent to Health"

## Troubleshooting

- **Nothing happens / "No dictionary":** the clipboard didn't have the T70 data. Copy again in the app first.
- **Dates come out wrong:** add **Get Dates from Input** on the date text before passing it to Log Health Sample.
- **Shortcut is slow:** a first export can have a few thousand heart rate readings. Later exports are much smaller.
- **Accidentally exported twice:** in the Health app, open the data type, tap **Show All Data**, and delete the T70 entries.
