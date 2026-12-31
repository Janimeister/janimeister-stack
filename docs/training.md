# How the app learns

How suggestions and insights are worked out, and how to turn on the AI coach.

Everything except the AI coach is plain arithmetic on the member's own workouts, in `worker/learn.ts`. Nothing is trained or compared between members. The app uses the last two years of workouts. It reuses the overview for up to 30 seconds when switching pages and refreshes it when the window regains focus or a member changes their data.

## The suggested workout

Workouts from the last 120 days that share at least half of their exercises count as one routine. The app suggests the routine that fits today best:

- it is usually done on this weekday (after three times), or
- its usual rest has passed, which finds a rotation such as A, B, A, B.

A routine that was given up doesn't come back. On a day that already has a workout there is no suggestion. After more than 120 days away, the dashboard invites the member to log a workout to restart suggestions.

## The next sets

| What happened                                                          | What the app fills in                                     |
| ---------------------------------------------------------------------- | --------------------------------------------------------- |
| The usual reps were done, as many times as the member normally repeats | More weight on the heaviest sets                          |
| Fewer reps than usual, or body weight only                             | One more rep in the weakest set                           |
| The workout felt easy                                                  | More weight without waiting, or 10% more time or distance |
| The workout felt hard                                                  | The same again                                            |
| A break of over three weeks, and three times the member's usual pause  | About 10–20% less                                         |

The step in weight, the number of repeats and the reps come from the times when the member added weight before. Until then, the rep target uses up to six previous workouts, excluding the latest attempt when there is earlier history. For weight increases, the app uses 2.5 kg (1 kg below 20 kg) after two workouts. One step is at most 10% or 2.5 kg, whichever is more.

## Insights

Each kind needs enough workouts before it appears. Strength is compared by an estimated one-rep max (Epley), or by reps when most workouts are without weight. Endurance is compared by distance, or by time.

A member can hide a kind of insight under **Insights**, and show all of them again.

The limits are in `insights` and `exerciseInsight` in `worker/learn.ts`, with tests in `tests/learn.test.ts`.

## AI coach

A member can ask for a short review of their latest workouts, at most three times in 24 hours. It uses the Claude API from Anthropic. The site owner pays for each review.

It is off until both of these are done:

1. Add `ANTHROPIC_API_KEY` to `WORKER_SECRETS` and release, or to `.dev.vars` for local testing. A key alone turns nothing on.
2. Choose **AI coach** under **Administration**. The change is saved in the administrator history and works without a release.

Turning it off hides the coach at once. The rest of the app doesn't depend on it.

**What is sent:** only when a member asks, their last 20 workouts (dates, exercise names, sets and how they felt), plus today's date, suggestions, insights, workout frequency and streaks calculated from up to two years of training. Notes, the member's name, email address and account ID are not sent. The page says this next to the button. Workout data can count as health data, so check your privacy text and your agreement with Anthropic, including how long it keeps requests, before you turn the coach on.

**What is stored:** only the latest successful review, which is also in the member's data download. Each successful review clears older review text. Request IDs and timestamps enforce the daily limit. The next successful review removes request records older than 24 hours. Deleting the account removes all records.

If a review fails, the Worker logs `coach.failed` without details. Check that the key is valid and the Anthropic account has credit. The model, the instructions and the limit are in `worker/coach.ts`.

## Checking off sets

In a new workout, check the sets you finish. The draft remembers your checks on this device. Adding a set copies the numbers but starts unchecked. If some sets are checked, confirm before saving just those sets. Unchecked exercises are left out of history and suggestions. Leave every box unchecked to log the whole workout at once. Saved workouts contain performed sets only.

## Rest between sets

Checking a set starts a 90-second rest by default. After the first checked set, you can choose another interval or turn it off for this workout. Skip the rest or add 30 seconds. The draft keeps the deadline across reloads. Unchecking the set cancels its timer.

## Comparing sets

When logging an exercise, each row shows the corresponding set from the last workout beneath the inputs. The editable values are the new targets. Additional rows without a previous match have no comparison.

## Workout duration

The first checked set of today's workout starts a stopwatch, and **Start timing** starts it earlier. Pause to adjust the duration or leave it blank for an untimed entry. Resume to add more time. A stopwatch that has run for less than a minute isn't saved, because the workout was then logged afterwards. The running clock includes time away from the page. History and the account download include the saved duration. Older workouts have no duration until edited.

## Installing Treeni

On the deployed HTTPS site, use the browser's install option or Add to Home Screen. Open the installed app online once. Its service worker preloads the public interface and fonts. It never caches account requests, workouts or authentication responses. Close all Treeni windows to let a waiting update take over.

## Offline logging

On a private device, enable offline logging under Settings, Workout data while connected. After installation, opening Workouts offline offers a new log or the local draft. History, suggestions and editing saved workouts need a connection. Save while offline to queue a new workout on this device. Open Workouts online with the same account to sync automatically. Keep browser storage until sync completes. Workouts that wait are listed on Workouts until they sync.

A sync only adds workouts. If an earlier attempt was saved but its answer was lost, the saved workout is kept as it is now, with later changes. The exception is a workout that was first saved online without an answer: then the version saved offline is newer and replaces it. A workout that the Worker refuses doesn't hold up the others. The member sees what it contains and can remove it.

Signing out turns off offline access but preserves pending uploads for the same account. Account deletion clears this device's pending uploads.

## Personal bests

After saving a new workout online, a trophy highlights improvements over previous results in the same unit within the two-year history. Hide record insights to turn this off. The effect respects reduced motion.

## Workout calendar

Insights shows one month at a time, starting each week on Monday. Shading distinguishes one, two and three or more workouts. Small numbers show exact daily counts. Only the last 730 days are included.

## Workout templates

Use Save as template in a new or saved workout. Name the routine and include all planned sets, even those left unchecked. Templates exclude dates, timers, effort and notes. Start or delete them under My templates. They belong to the account, appear in the export and are deleted with it.

## Muscle groups

The chart counts recorded strength sets over 28 days, including today. Starter names have suggested groups. Assign custom lifts or change any group on this device. Each set counts once, regardless of load or reps. The chart shows set counts.

## Importing from another tracker

Open Settings, Workout data. Choose a UTF-8 comma- or semicolon-separated CSV, one set per row, up to 2 MB and 250 workouts. Preview before importing. Rename unfamiliar export headers to match these examples.

```csv
Date,Workout Name,Exercise Name,Weight,Reps,Seconds,Distance
2026-03-02 18:30,Monday,Squat,60,8,,
2026-03-02 18:30,Monday,Squat,60,7,,
2026-03-04 09:00,Run,Running,,,1800,5
```

The importer also recognizes start_time, title, exercise_title, weight_kg, weight_lbs, duration_seconds and distance_meters. Use ISO dates or English dates like 2 Mar 2026. Choose metric or imperial for unlabeled weight and distance. Use reps for strength and seconds for endurance. Rows with no reps, time or distance are left out and counted in the preview. If a row can't be read, the message gives its number and nothing is imported. Check the preview for missing or incorrect units. Only exercise names, dates and set values are uploaded. Start time and title identify a workout within an account. Reimporting the same key skips it even if its sets changed. Changing either field makes a separate workout. Each workout saves separately, so a failed import can be retried.
