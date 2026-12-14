# T70 Bluetooth protocol (what this app uses)

Summary of the commands T70 Studio sends and understands. Facts come from public community research on GloryFit-family
watches (Gadgetbridge's GloryFit driver, davidbuzz/RyzeWaveWatch notes). Not every item has been confirmed on the T70 yet.

## Channels (Bluetooth Low Energy)

| Service | Write | Notify | Use |
|---|---|---|---|
| `55FF` | `33F1` | `33F2` | commands and replies |
| `56FF` | `34F1` | `34F2` | data channel (sleep stages arrive here) |
| `180F` | | `2A19` | standard battery level |
| `D0FF`, `6287` | | | Realtek firmware update. **Never touched.** |

Reading `33F1` returns a 20-byte feature list. Bit 0 of the last byte means the watch wants a pairing password.
Packets are raw bytes, first byte is the command. Years are 2 bytes, big-endian.

## Commands

| Send | Reply | Meaning |
|---|---|---|
| `A1` | `A1 <text>` | firmware version |
| `A2` | `A2 <pct> [01 = charging]` | battery |
| `A3 yyyy MM dd HH mm ss` | `A3 …` | set time |
| `B2 FA` | `B2 yyyy MM dd HH steps16 …` per hour, then `B2 FD xx` | step history |
| `31 01` | `31 01 yyyy MM dd n`, then on `34F2`: `32 (HH mm stage 01 minutes16)×n`, then `31 02` | sleep with stages |
| `F7 FA 00 00 00 00 00 00` | `F7 yyyy MM dd HH (12 × bpm)`, then `F7 FD xx` | heart rate history, 10-min slots, HH = end of a 2-hour window, `FF` = no reading |
| `34 FA` | `34 FA yyyy MM dd HH mm (12 × %)`, then `34 FA FD xx` | blood oxygen history, same layout |
| `D6 02`, wait 1.5 s, `E5 11` | `E5 11 00 <bpm>` about once a second | live heart rate (`E5 00` stops) |
| `34 11` | `34 00 00 <pct>` after about a minute | blood oxygen spot check (ignore an early `34 00 FF FF`) |
| `C5 00 <type> <len> <16 B text>`, `C5 <i> <16 B>` …, `C5 FD` | `C5 <i>` per chunk, `C5 FD …` | show a notification. Text is UTF-16BE, max 127 characters. Types: 3 SMS, 4 generic, 19 email. Never type 0 (that's an incoming call) |
| — | `D1 0A 01` / `D1 0A 00` | "Find phone" pressed / stopped on the watch. App answers `D1 0A 00` to stop it |

## Sleep stage codes

Seen: 1, 2, 3, 4. Meaning not confirmed. The app assumes 1 deep, 2 light, 3 REM, 4 awake (`STAGES` in `js/core.js`).

## Never send

`AD`: factory reset / erase everything.
