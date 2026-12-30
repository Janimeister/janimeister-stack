# How the app learns

How suggestions and insights are worked out, and how to turn on the AI coach.

Everything except the AI coach is plain arithmetic on the member's own workouts, in `worker/learn.ts`. Nothing is trained or compared between members. It is worked out again on every visit from the last two years, so a corrected or deleted workout changes the result at once.

## The suggested workout

Workouts from the last 120 days that share at least half of their exercises count as one routine. The app suggests the routine that fits today best:

- it is usually done on this weekday (after three times), or
- its usual rest has passed, which finds a rotation such as A, B, A, B.

A routine that was given up doesn't come back. On a day that already has a workout there is no suggestion.

## The next sets

| What happened                                                          | What the app fills in                                     |
| ---------------------------------------------------------------------- | --------------------------------------------------------- |
| The usual reps were done, as many times as the member normally repeats | More weight on the heaviest sets                          |
| Fewer reps than usual, or body weight only                             | One more rep in the weakest set                           |
| The workout felt easy                                                  | More weight without waiting, or 10% more time or distance |
| The workout felt hard                                                  | The same again                                            |
| A break of over three weeks, and three times the member's usual pause  | About 10–20% less                                         |

The step in weight, the number of repeats and the reps come from the times when the member added weight before. Until there are any, the app uses 2.5 kg (1 kg below 20 kg) after two workouts. One step is at most 10% or 2.5 kg, whichever is more.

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

**What is sent:** only when a member asks, their last 20 workouts (dates, exercise names, sets and how they felt), and the suggestions and insights that the app already worked out. Notes, the member's name, email address and account ID are not sent. The page says this next to the button. Workout data can count as health data, so check your privacy text and your agreement with Anthropic, including how long it keeps requests, before you turn the coach on.

**What is stored:** the latest review, which is also in the member's data download and is deleted with the account.

If a review fails, the Worker logs `coach.failed` without details. Check that the key is valid and the Anthropic account has credit. The model, the instructions and the limit are in `worker/coach.ts`.
