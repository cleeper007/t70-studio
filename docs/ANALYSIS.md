# How the analysis works

Everything lives in `js/core.js` and runs in your browser. None of it is medical advice.

## Nights

Each night is filed under the date you woke up. Sleep segments that start after noon belong to the evening before.

- **Fell asleep:** start of the first non-awake segment
- **Woke up:** end of the last non-awake segment
- **Asleep:** deep + light + REM minutes (awake minutes don't count)
- **Efficiency:** time asleep ÷ time from falling asleep to waking up

Bedtimes are compared as minutes after 6 PM, so 11:30 PM and 12:30 AM count as one hour apart, not 23 hours.

## Sleep score (0 to 100)

T70 Studio's own score, made up for this app:

| Part | Points | Full points when |
|---|---|---|
| Time asleep | 40 | 8 hours or more |
| Efficiency | 25 | 95% or more (0 points at 75% or below) |
| Deep sleep | 20 | 20% or more of sleep is deep |
| Steady bedtime | 15 | Same as your usual bedtime (0 points when 90+ min off) |

"Usual bedtime" is the median of your previous 14 nights (needs at least 3).

Because the stage labels are a guess (see the README), the deep sleep part is the least reliable.

## Resting heart rate

For each day, the median of the 10-minute heart rate readings taken while you were asleep. With no sleep data that day,
it uses the average of the lowest quarter of that day's readings.

## Overnight blood oxygen

Average of the readings taken while asleep (or the whole day if there were fewer than 3 during sleep).

## Insights

The Trends tab compares the last 7 days with the 7 before. An insight only shows up when the change is big enough to mean something:

| Topic | Shows when |
|---|---|
| Time asleep | changes by 10+ min (warns if the average is under 7 hours) |
| Bedtime | shifts by 15+ min |
| Bedtime consistency | spread over 60 min (warning) or under 30 min (praise) |
| Sleep score | changes by 3+ points |
| Resting heart rate | changes by 2+ bpm |
| Steps | changes by 10%+ (today is left out because it isn't over) |
| Blood oxygen | more than 20% of readings under 90% (suggests mentioning it to a doctor if it keeps happening) |
