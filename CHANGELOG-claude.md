# Claude run log (branch `claude`)

Each scheduled run appends a dated section: what changed and why, anything unfinished, and ideas for next time. Nothing here has been merged to `main`. Yams reviews it first.

## 2026-10-28 (Wed)

Build status: `npm run lint` shows 0 errors and 8 warnings (there were 17 before this run). `tsc` is clean. `jest` passes 159 tests, up from 138. `expo export -p web` builds. I checked the main flows in a headless browser in offline/local mode, in light and dark themes and in kg and lbs.

### Bugs fixed
- **Weights entered in kg were saved as lbs.** The database stores lbs. Every screen showed weights converted, but the screens where you type them did not convert. So 100 typed in kg mode was saved as 100 lb, and history then showed 45.4 kg. The workout logger, routine editor and workout editor now show and accept the display unit. They only write when the visible value actually changes, so no rounding drift. The routine editor's column header was hard-coded to "LBS".
- **PR records could get worse.** A volume-only PR wrote that day's lighter top weight over the all-time max, and the reverse. A cardio distance PR erased the best pace. The record now keeps the better value per field (`mergeStrengthRecord`). Strength PR detection also ignores cardio records.
- **Rest timer was wrong after locking the phone.** It counted ticks, and JS timers pause in the background. It is now based on the wall clock. It also survives minimizing the workout and is cleared when you finish or discard.
- **Previous-session numbers were missing for exercises added mid-workout.** This covered every quick-start workout.
- **An in-progress workout was lost after an app restart or page reload.** The resume bar only lived in memory. It is now restored from the database. `getActiveSession` no longer errors if two open sessions exist.
- **Exercise detail showed dates one day early in US time zones.** Fixed, along with a possible crash when a PR value was 0.
- Routine Move Up/Down order was saved but never applied when the list loaded.
- Tab bar labels were clipped.
- Offline sign-in/up never navigated into the app.
- The rest notification now uses the Android high-importance channel.
- Text inputs can no longer save NaN, and comma decimals ("82,5") are accepted.

### UX and visual
- **Quick Start:** "Start Empty Workout", named by time of day. It turns into "Resume …" while a workout is running. Starting a second workout now offers to resume the first.
- **Logging like Strong/Hevy:**
  - Tap the PREVIOUS value to copy it into the set.
  - Checking an empty set logs last time's numbers.
  - Previous values show as placeholders.
  - Decimal and number keypads.
  - Haptics on set complete, PRs and rest end.
- **Finish confirmation** when sets are unfinished or none are completed.
- **Rest banner:** progress bar, −15s / +30s / Skip, turns amber in the last 10 seconds, respects the safe area.
- **Exercise detail:** Est. 1RM (Epley) tile, Max Weight / Est. 1RM chart toggle, best set highlighted, round y-axis numbers, better empty states.
- **Sign-in screen:** logo, wordmark and tagline, show-password toggle, autofill hints for password managers, basic validation.
- Volumes are shown as whole numbers, so no more "800.1 kg".
- The resume bar only floats over tab screens.

### Performance
- Workout set rows no longer re-render every second. The rest-timer callbacks are stable now and the elapsed clock is its own component.
- Exercise history loads in one query (chunked) instead of one request per past session.

### Needs Yams's decision or check
- **`routines.routine_order` column:** the app writes it, but `backend/supabaseSchema.md` doesn't list it. If the column doesn't exist in Supabase, reordering silently fails. A one-line migration would fix that. I didn't add one, because I can't see the live database.
- **Empty sets now log last session's numbers.** Checking a set with empty inputs copies them, the way Strong/Hevy do. Say if you'd rather it stay empty.

### Not done / ideas for next run
- **Offline launch is fragile.** `networkStatus` starts as "connected" and NetInfo resolves later. Data calls go to the in-memory `localDb` when offline, and the read cache covers only some reads. Worth a careful pass.
- Routine cardio targets are always in miles, but the workout screen follows the km/mi setting.
- A workout summary screen after Finish (PRs, volume, duration, share) to replace the plain alert.
- Plate calculator and per-exercise rest times.
- Exercise detail for cardio exercises (it currently shows weight stats).
- The remaining lint warnings are mount-only effects (`loadSession` etc.).

## 2026-10-29 (requested by Yams)
- **Account settings page (like Hevy's):** Settings → Account now opens its own screen with Change Username, Change Email and Update Password, plus Delete Account at the bottom. It replaces the old Change Password row and the Danger Zone section.
  - **Change Email** calls `supabase.auth.updateUser({ email })`, and Supabase emails a confirmation link. The app's root URL has to be in Supabase → Auth → Redirect URLs for that link to bring you back into the app.
  - **Update Password** now asks for your current password first and checks it before saving the new one.
- The shared settings building blocks (SettingItem, SettingSection, ModalShell) moved to `components/SettingsUI.tsx`.

## 2026-10-30 (Fri)

Build status: `tsc` is clean. `npm run lint` shows 0 errors and the same 8 warnings as before. `jest` passes 194 tests in 19 suites (up from 159). `expo export -p web` builds. I checked every UI change in a headless browser at phone width, in light and dark, using local mode.

### Features
- **Workout Complete summary (like Strong/Hevy).** After Finish you see a recap: duration, volume (distance for cardio-only workouts), sets and PR count, plus each exercise's best set with PR badges. It replaces the "New PRs!" alert and the automatic photo prompt. The photo is now an optional **Add Photo** button.
- **Per-exercise rest timers.** Set one from an exercise's ••• menu → Rest Timer (Default, Off, or 0:30–5:00). It's remembered for that exercise in every workout. A small timer pill next to the name shows and changes it. Stored on the device, so there's no schema change.
- **Plate calculator.** Tap a set number → Plate Calculator. It shows the plates per side and a picture of the loaded bar, works in lbs or kg, lets you pick the bar weight (which it remembers), and shows the closest load when the weight can't be made exactly.
- **Exercise detail for cardio.** Shows Longest / Longest Time / Best Pace, a Distance/Time chart, and history with distance, time and pace, instead of weight/reps tiles.
- **New exercises start with sets ready.** Adding an exercise mid-workout creates as many sets as last time (one if it's new), so you can log right away.

### Bugs fixed
- **Offline use for signed-in Supabase users** (the "offline launch is fragile" item from last run):
  - **Couldn't start workouts offline.** Auth switched to the empty in-memory store when offline, so starting a workout said "Not authenticated". It now always uses Supabase's saved session, falling back to the copy on the device after the access token expires.
  - **Couldn't start routines offline.** Starting a routine offline failed with "Routine not found". It's now built from the cached routine. Starting it online keeps that cache fresh.
  - **Requests that can't reach the server** (gym "lie-fi", or a cold start before NetInfo reports offline) now serve cached data instead of an error.
  - **Offline sign-in no longer creates a fake local account** that could never sync. Offline sign-out now actually signs out.
- **Edit Workout couldn't edit cardio sets.** They showed as weight/reps. They now edit distance and time, and pace is recomputed. Exercises added there get the right type.
- **Routine cardio targets were always in miles.** They now follow the km/mi setting. A shared `useDistanceUnit()` hook means Settings changes reach screens that are already open. Profile used to stay on "mi" after switching back to km.
- **Profile cardio "Sessions" was always 1 with Supabase** (it read a column the query never selected). The query is now chunked.
- **Profile chart showed 6 empty future weeks.** It now shows the last 13 weeks with whole-number y-axis steps, and labels aren't truncated. Workouts that run past midnight no longer count 0 minutes.
- Best Pace shows /mi for mile users. "Best: 1 days" now reads "1 day".
- The app crashed at import when the Supabase env vars were missing, instead of running in local-only mode.
- **Headers** used a fixed 56–60px top padding: too tight under the Dynamic Island, wasted space on web and Android. They now use the real safe-area inset (`useHeaderTop`).
- A review subagent checked the diff. I fixed what it found:
  - The adding-exercise race (set inserts now run in parallel).
  - The iOS modal stacking on Finish.
  - Overly broad network-error detection.
  - A load race in the rest overrides.

### Notes / needs Yams's decision
- **Someone else pushed to `claude` during this run:** commit `a40706f` "Fix typecheck in authOffline test". It made the same one-line fix I had just made. I merged it (no force-push). If two scheduled runs overlap, they may race on this branch.
- `routines.routine_order` is still not in `supabaseSchema.md` (carried over from last run).
- Offline workouts still live in the in-memory local store until they're finished and queued. If the app is killed mid-workout while offline, that workout is lost. Fixing this means persisting `localDb` in-progress sessions to AsyncStorage.

### Ideas for next run
- Persist in-progress offline workouts (see above).
- Warm the routine caches for every routine when the home screen loads online (today only routines you've started or opened are cached).
- Supersets, and "Replace exercise" keeping the set count.
- Share card / image of the workout summary.
- Fix the remaining 8 lint warnings (mount-only effects).
- `startWorkoutFromRoutine` online assumes PostgREST returns inserted rows in order. Mapping by `exercise_order` would be safer.

## 2026-11-02 (Mon) — backfilled on 11-04

The Monday run pushed its commits but didn't write a log entry or update the PR description. This list comes from its commit messages:
- **Offline:** workouts started offline or in local mode survive restarts and reconnects. Logging keeps going when the signal drops mid-workout (outbox for server workouts). PRs set offline are queued too. Every routine is cached for offline starts.
- **Exercise picker:** a browse list, recents, muscle filters and smarter search.
- **During a workout:** exercise notes, reordering, Enter in the weight box jumps to reps, and working sets numbered after warm-ups.
- **History:** Repeat a past workout, Save a past workout as a routine, and a workout calendar on the profile.
- **Routines:** cards list their exercises, and a routine can be duplicated.
- **Other:** a Personal Records screen, the exercise chart zooms to your range, and the last lint warnings are cleared.

## 2026-11-04 (Wed)

Build status: `tsc` is clean, `npm run lint` shows 0 errors and 0 warnings, `jest` passes 272 tests in 32 suites (up from 243), and `expo export -p web` builds. I checked the changed screens in a headless browser at phone width, in light and dark, in local mode. Two read-only audit subagents looked for bugs, and a third reviewed my diff. I fixed what they found.

### Bugs fixed
- **Set numbers collided after deleting a set.** Removing a middle set and then adding one gave 1, 3, 3. Sets could then swap order on reload, and finishing a routine workout copied two sets into one template set. Adds now use the next free number, deletes renumber the rest, and add/delete run one at a time per exercise. This covers the workout logger, the routine editor and Edit Workout.
- **The same exercise twice in one workout saved the wrong PR.** The record was built from the first instance's sets only. For cardio, a worse second instance could overwrite the record.
- **PRs never came down.** A 2250 lb typo saved as a PR stayed forever, even after fixing it or deleting the workout. Leaving Edit Workout, or deleting a workout, now rebuilds those exercises' strength records from history.
  - It runs only when the server is up to date (online, nothing waiting to upload), inside the outbox lock, and it stops on any read error.
  - Edits made offline are remembered and rebuilt after the next sync.
- **Edit Workout:**
  - It couldn't mark sets done or not done, so numbers typed into an unticked set never counted. Each row now has a done checkbox.
  - Warm-ups number as W, 1, 2.
  - Rows no longer overflow on narrow (web) screens. The routine editor had the same overflow, now fixed.
- **The Previous column:**
  - It showed unticked sets from last time, and ticking an empty set logged them as done.
  - In local/offline mode it only looked at the very last workout. Mon legs → Wed push → Fri legs showed nothing for Friday's squats.
- **Routine screen:**
  - Replacing an exercise (Squat → Running) kept the old type.
  - Starting a routine while another workout was running stranded the first. It now offers Resume, like Home.
- **Workouts past midnight** showed "—" and were left out of the Longest and Avg Time stats. One shared duration helper replaces three copies.
- **A half-started routine** (the exercise or set insert failed) is deleted instead of coming back as "Resume".
- **History and profile:**
  - Local mode counted the workout in progress as history (streak, calendar, totals).
  - A failed delete still removed the card. A failed discard cleared the bar.
  - Profile totals didn't update after a delete.
  - Records showed 102.5 as 103.
  - An offline finish or delete didn't update cached history.
  - The calendar was stuck on the launch month.
- **Sign-out** now clears the workout bar, rest timer and notification, so the next user doesn't inherit them.
- **kg round trip:** 61.25 kg came back as 61.2. Storage now keeps three decimals, and display keeps 0.05 kg steps exact.
- **Rest notifications:** quick +30s/−15s taps could leave an extra alert that fired early, and Skip during a pending schedule was undone.
- **Workout Complete best set:** a set over 12 reps scored as zero, so 60×5 beat 100×15.

### UX
- **Rep Records on exercise detail** (like Strong's Records tab): the heaviest weight for each rep count from 1 to 12, with its date and estimated 1RM. A rep count is skipped when a heavier set for more reps already beats it.
- **Share from Workout Complete:** a text recap (duration, volume, sets, best sets, PRs) sent to the share sheet.
- **Exercise search:**
  - "bench press" now puts Barbell Bench Press first.
  - Words must match the start of a word, so "run" finds Running, not Crunches.
  - Common lifts get a boost, and plainer names win ties.
- **Light mode:** the weight/reps boxes in the logger were white on white. They now have a light grey fill.
- The set options sheet shows the on-screen set number ("Set 2", "Warm-up Set"), not the stored one.

### Needs Yams's decision or check
- **`completed = null`:** older set rows may have `completed` as null (the column is nullable). I now treat null as done everywhere: history, charts, Previous and the PR rebuild. Before, history/charts treated null as not done. Say if null should mean not done.
- **Warm-ups still count toward PR max weight and volume,** in both the existing PR code and the new rebuild. Strong leaves them out. That's a one-line change in each place if you want it.
- **Routine/session deletes assume Supabase cascades or the outbox deletes children.** The direct `deleteWorkoutSession` path relies on the FK. Discard already worked this way.
- **Still open from earlier runs:** `routines.routine_order` isn't in `supabaseSchema.md`.

### Ideas for next run
- Supersets (needs a schema column, e.g. `superset_group` on `session_exercises`/`routine_exercises`).
- Set types beyond warm-up (drop set, failure) and optional RPE per set.
- A share image for the workout summary.
- The "Offline" badge in local-only mode could say "Local" instead.
- `app/workout.tsx` is about 1,750 lines. Splitting the set row and the modals into components would help.

## 2026-11-06 (Fri)

Build status: `tsc` is clean, `npm run lint` shows 0 errors and 0 warnings, `jest` passes 295 tests in 38 suites (up from 272 in 32), and `expo export -p web` builds. I checked the changed screens in a headless browser at phone width, in light and dark, in local mode. A read-only subagent audited the screens past runs hadn't covered (routine editor, Explore, Settings, auth, records, exercise detail, picker). A second one reviewed my diff, and I fixed what it found.

### Bugs fixed
- **Offline edits that vanished (signed in, no signal):**
  - Routine edits (add/remove sets, rename, delete, reorder), Add Program, Save as Routine, custom exercises and Edit Profile all wrote to the on-device store. That store never syncs, so the change looked saved and then disappeared.
  - They now show "You're offline…" instead (`offlineAccountWrite` in `db.tsx`). Workouts keep their offline outbox, and local-only mode is unchanged.
  - The exercise picker's Create form says it needs a connection.
- **Finishing a routine workout offline** never updated the routine's targets. They're now queued in the outbox (new `routine_exercise_sets` updates), and the cached routine is patched so the next offline start shows them.
- **A routine with the same exercise twice** (heavy squats, then back-off squats): on Finish, both instances' sets went into the last template. Instances are now paired in order (`utils/routineMatch.ts`).
- **Settings → Rest Timer:**
  - The field showed 90 until the saved value loaded, and Done could save that 90.
  - The Settings row didn't update after a change.
  - 100s showed as "1.6666666666666667m"; it's now 1:40. The duration is shared by every rest-timer hook.
- **Edit Profile:**
  - A cancelled photo pick was uploaded on the next Save.
  - The cached avatar was shared between accounts on the same device.
  - An avatar-upload warning closed before you could read it, and a fixed username error left the sheet stuck open.
  - If the photo uploaded but the profile save failed, a retry dropped the photo.
- **Routine editor:** on iOS/Android, tapping Done right after typing a target dropped that value (the rows unmounted before blur). Rows now save on unmount. Name/description save errors are shown now, too.
- **Add Program:** a failed exercise or set was skipped and "Program Added!" still showed. Any failure now removes what was created and says so.
- **Custom exercise:** a failed save still selected it, and a double tap created two.
- **Bodyweight program:** it included a barbell glute bridge, "Push-Up" pointed at Incline Push-Up, and two ids were both called "Glute Bridge". A new test checks program ids, names and equipment.
- **Offline badge:**
  - It read the build-time "server configured" flag, so local-only builds always said "Offline", and signed-in users who lost signal saw nothing.
  - Home now shows **Local** (neutral) or **Offline** (amber, live from NetInfo).
- The Profile Sets total now counts `completed = null` sets, matching history.

### New / UX
- **Live PR trophy while logging (like Hevy):** tick a set heavier than your record and a small trophy appears on its set number, with a haptic. It marks one set per exercise and only when you have an earlier record.
- **Muscle Split card on Profile:** working sets per muscle group (Chest/Back/Shoulders/Arms/Legs/Core) over 7 or 30 days. Warm-ups, cardio and stretching are left out.
- **"Last done …" on routine cards** (today / 5 days ago / Sep 14), so you can see which day of a split is next.
- **About card on exercise detail:** equipment, primary and secondary muscles, and collapsible step-by-step instructions from the exercise library.
- **Workout header:** Volume is always shown for strength workouts, so the bar doesn't jump on the first set.
- Long exercise names wrap on Workout Complete.

### Code quality
- `app/workout.tsx` went from about 1,750 to about 1,390 lines. The set row, note box and clock are now `components/StrengthSetRow.tsx`, `ExerciseNote.tsx` and `ElapsedTime.tsx`.

### Needs Yams's decision or check
- **Offline routine/profile edits are now refused, not queued.** Queuing them would need outbox support for routines (temp ids for new routines/exercises). Say if you want that.
- **Queued routine-target updates can land after a newer online edit** if you edit the routine online before the queue flushes. This is rare, because the queue flushes on reconnect.
- **Still open from earlier runs:**
  - Should warm-ups count toward PRs? Strong leaves them out. The live trophy follows the current rule (they count).
  - `completed = null` counts as done.
  - `routines.routine_order` isn't in `supabaseSchema.md`.

### Ideas for next run
- Outbox support for routine edits, so routines can be edited offline.
- Supersets (needs a schema column).
- Set types (drop/failure) and RPE.
- A share image for Workout Complete.
- Split the remaining modals (set options, exercise options, rest picker) out of `workout.tsx`.
- A "next up" hint for split programs.

## 2026-11-09 (Mon)

Build status: `tsc` is clean, `npm run lint` shows 0 errors and 0 warnings, `jest` passes 323 tests in 40 suites (up from 295 in 38), and `expo export -p web` builds. I checked the changed screens in a headless browser at phone width, in light and dark, in local mode. A read-only subagent audited the 11-06 code, and a second one reviewed this run's diff. I fixed what both found.

### Bugs fixed
- **Save as Routine and Duplicate Routine could half-save silently.** A failed exercise or set insert (dropped signal, or the offline refusal) was skipped, and you still got "Routine saved". They now delete the partial routine and show the error, like Add Program. If that delete is also refused, the message says a partial copy was left.
- **Routine finish wrote warm-up numbers into working targets.** Sets were copied back by raw set number, so a workout with warm-ups the routine didn't have overwrote targets 1–3 with bar×10, 90×5, 135×3 and dropped the real working sets. Warm-ups now pair with the routine's warm-ups and working sets with working sets (`matchRoutineSets`).
- **Repeated exercises in a routine (heavy + back-off squats):**
  - Deleting the heavy squats mid-workout made the back-offs overwrite the heavy template. Exact (exercise, position) matches now pair first.
  - Positions are only trusted when every occurrence lines up, because reordering renumbers the session.
- **Edit Profile:**
  - A photo that uploaded while the profile save failed showed on reopen but was never saved. The cache is now written only after the save succeeds.
  - In local-only mode every photo pick ended in a stuck "upload failed" warning. The picker is off there, with a hint.
- **Muscle Split and the picker's muscle chips ignored custom exercises** whose muscle was typed as "Quads", "Abs", "Delts", "Bicep", "Glute" or "Calf". `canonicalMuscle` maps gym words to the library's names.
- **PREVIOUS column lined up by position,** so adding warm-ups put last time's working sets beside today's warm-ups, and tick-empty copied them. It now pairs warm-ups with warm-ups and working with working, like Hevy.

### New / UX
- **Warm-up Sets** (exercise ••• menu, like Strong's warm-up calculator): ramps to the first working set's weight (typed, or last time's). Barbell lifts get the empty bar ×10, then ~40%×5, 60%×3, 80%×2, rounded down to 5 lb / 2.5 kg. It uses the bar picked in the plate calculator. Running it again replaces unticked warm-ups and skips steps you've already ticked.
- **Weekly streaks.** The day streak broke on every rest day, so a Mon/Wed/Fri lifter was stuck at "1 day". Streaks now count weeks with at least one workout (like Hevy).
- **Weekly goal** on Profile → This Week: pick 1–7 workouts per week and see a progress bar ("2/3 workouts", green when hit). Stored on the device.
- **Exercise picker: Popular section** above A–Z. New accounts used to open on "3/4 Sit-Up".
- **Workout Complete: "Your 12th workout"** pill, like Strong.
- **Exercise detail: Volume chart** next to Weight and Est. 1RM.

### Code quality
- The set, exercise and rest-timer menus in `workout.tsx` now share `components/ActionSheet.tsx` (`ActionSheet` + `SheetOption`). `workout.tsx` is about 130 lines shorter. Taps on a sheet's title no longer close it, and the bottom padding follows the safe area.

### Needs Yams's decision or check
- **Routine finish now ignores warm-ups that the routine doesn't have**, instead of writing them over working targets. If you'd rather it add new warm-up rows to the routine, say so.
- **Weekly goal and streak rules:** the streak counts weeks with ≥1 workout, not weeks that hit the goal. The goal is stored per device, not per account.
- **Still open from earlier runs:**
  - Should warm-ups count toward PRs? Strong leaves them out.
  - `completed = null` counts as done.
  - `routines.routine_order` isn't in `supabaseSchema.md`.
  - Offline routine edits are refused rather than queued.

### Ideas for next run
- Store `routine_exercise_id` on session exercises (a schema column), so routine finish doesn't have to guess which instance is which.
- Warm-up Sets in the routine editor too.
- The chart's last data label is clipped at the right edge on exercise detail.
- The workout count reads history, which Supabase caps at 1,000 rows by default.
- Supersets, set types (drop/failure) and RPE (all need schema columns).
- A share image for Workout Complete.

## 2026-11-11 (Wed)

Build status: `tsc` is clean, `npm run lint` shows 0 errors and 0 warnings, `jest` passes 350 tests in 43 suites (up from 323 in 40), and `expo export -p web` builds. I checked the changed screens in a headless browser at phone width, in light and dark, in local mode with about 3 months of seeded workouts. Two read-only audit subagents went through Profile/history and the workout logger. Two more reviewed this run's diffs. I fixed what all four found.

### Bugs fixed
- **Profile stopped counting after a few hundred sets (Supabase).**
  - Profile's batch reads passed every id in one `.in()` list. PostgREST returns at most 1000 rows and says nothing, so totals, Muscle Split, the calendar and the chart quietly dropped older workouts.
  - New `backend/paging.ts` splits id lists into chunks of 150 (at most 6 requests at a time) and pages each one with a unique tiebreak order.
  - It's used for workout history, the batch session reads, exercise history and cardio stats.
- **Workout logger:**
  - **A number still being typed was skipped.** Add Set, Finish and the minimize chevron don't blur the box, and rows only saved on blur. So Add Set copied the set before, and minimize could drop the value. Rows now report unsaved typing (`onDraft`), and those taps save it first. Ticking a set, tapping PREVIOUS, deleting a set or exercise, and changing an exercise's type all clear that row's draft.
  - **Add Set used one double-tap guard for every exercise**, held for the whole save. A quick tap on another exercise was dropped. The guard is now per exercise and short.
  - **Discard didn't check the delete.** A refused delete looked discarded, then the workout came back as "Resume".
  - **Replace Exercise (strength ↔ cardio)** kept the old weight × reps. They showed as empty cardio rows but still counted as completed sets and header volume. The sets are now reset, and header volume leaves cardio out.
  - **Cardio rows:**
    - Numbering is now W, 1, 2, like strength rows.
    - Tap PREVIOUS to copy last time's distance and time.
    - Ticking an empty row logs last time's numbers instead of an empty set.
    - Add Set copies distance and time.
    - They use the same check icon and screen-reader labels as strength rows.
- **Workout Complete:**
  - The same exercise twice (top set plus back-offs) counted its PR twice ("2 new PRs!").
  - A first-ever exercise is no longer announced as a PR. Its record is still saved as the baseline. This matches the live trophy, and before, a new user's first workout was all PRs.
- **Profile:**
  - Loads overlap (focus, pull-to-refresh, back-to-back deletes). If they finished out of order, a deleted workout came back. Only the newest load writes now.
  - A failed exercise or set read shows an error instead of all-zero totals.
  - Coming back from Edit no longer shows a full-screen spinner or loses your scroll position.
  - Big stat totals are compact (161K, 1.23M) and stay on one line.
- **Weekly chart:** labels sat half a label to the right of their bars, and the current week was never labelled. Both are fixed, with a small gutter at each end.
- **Exercise detail:** the chart opens on the newest sessions. The title falls back to the library name after a web reload.
- **Records screen:** a failed load spun forever. It now shows an error with Try Again.
- **History card delete:** a thrown error left the card dimmed with no message.
- **A record lowered by an edit or delete** was dated today, which put it at the top of "Most recent". It now keeps the date it was really set.
- **Local-mode Cardio Summary** now counts `completed = null` sets, the same as history. Supabase cardio stats too.
- **Routine view:** an exercise with no planned sets says so, instead of showing a bare SET/LBS/REPS header.

### New / UX
- **Up next on Home.** Of the routines done in the last six weeks, the one done longest ago gets an outline and an UP NEXT pill (Pull after Push).
- **Top Lifts card on Profile** (like Strong's and Hevy's widgets).
  - Shows your most-logged lifts from the last 90 days, each with its estimated 1RM, the 30-day change and a sparkline.
  - Tap a lift for its detail.
  - It needs no extra requests.
- **PR trophy on history cards** (like Hevy's feed): "🏆 2 PRs" on workouts where exercises beat every earlier workout's heaviest weight. It's worked out from history, so edits and deletes update it.
- **Keep Screen On in Workouts** (Settings → Preferences, on by default, stored per device).
  - The workout screen keeps the phone awake while a workout is running.
  - It uses `expo-keep-awake`. That package was already in the Expo SDK and is now listed in package.json.
  - I checked it on web with a fake Wake Lock: the lock is taken during a workout, released on leaving, and never taken when the setting is off.

### Code quality / notes
- **The app runs the React Compiler.** It memoizes hook return values, so a hook that reads a module-level variable during render goes stale. My first keep-awake hook did this and never took the lock. Shared settings should live in hook state, as `useUnits` and `useExerciseRest` already do.
- `paging.ts` assumes Supabase's default API "Max rows" of 1000. If that setting is ever lowered, lower `PAGE_SIZE` to match.

### Needs Yams's decision or check
- **First-time exercises are no longer PRs** on Workout Complete or the history pill. Say if you'd rather celebrate them.
- **Keep Screen On defaults to on.**
- **The Profile "Sets" total counts warm-ups (and cardio sets), but Muscle Split doesn't.** On the test data that was 120 vs 27. This is the same open question as warm-ups and PRs.
- **The history-card PR pill counts weight PRs only.** Workout Complete also counts volume PRs.
- **Still open from earlier runs:**
  - Should warm-ups count toward PRs?
  - `completed = null` counts as done.
  - `routines.routine_order` isn't in `supabaseSchema.md`.
  - Offline routine edits are refused rather than queued.
  - Routine finish ignores warm-ups the routine doesn't have.

### Ideas for next run
- Swipe-to-delete set rows (needs a `GestureHandlerRootView` at the root, so a native check first).
- Outbox support for routine edits.
- A share image for Workout Complete (needs `react-native-view-shot`).
- Supersets, set types and RPE (schema columns).
- `routine_exercise_id` on session exercises, so routine finish doesn't have to guess.

## 2026-11-13 (Fri)

Build status: `tsc` is clean, `npm run lint` shows 0 errors and 0 warnings, `jest` passes 365 tests in 44 suites (up from 350 in 43), and `expo export -p web` builds. I checked the changed screens in a headless browser at phone width, in light and dark, in local mode with about 3 months of seeded workouts. Two read-only subagents audited the data layer and the routine/Edit Workout screens. A third reviewed this run's diff, and I fixed what it found.

### Bugs fixed
- **Signing out could send one account's workouts to the next account.**
  - Workouts queued offline were uploaded under whoever signed in next (the queue rewrote `user_id`). They now wait for their own account.
  - Queued changes to server workouts (the outbox) were replayed under the next login, refused by row-level security, and lost. On sign-out they're now set aside per account (`parkOps`) and put back when that account signs in again (`unparkOps`). A change that's mid-upload isn't set aside, so it can't upload twice.
  - A sync that repeats after its account signed out does nothing now.
  - Settings → Sign Out says when changes haven't uploaded yet.
- **Workouts logged offline sorted by upload time.** Monday's offline workout uploaded on Friday showed as the newest, and PREVIOUS used its numbers. They now upload with `created_at` = when they happened.
- **A workout could upload twice** if the app closed after the upload but before the queue was trimmed.
- **Sync stalled in "lie-fi".** If the server couldn't be reached while NetInfo said "connected", queued changes waited for the next offline→online change. The sync now retries on a 30 s → 5 min backoff and when the app comes back to the foreground.
- **Starting a routine:**
  - Read errors were ignored: a failed read started an empty workout, and a failed template read also wiped the offline copy of every template.
  - On lie-fi it now starts from the cached routine instead of "Routine not found".
- **Routine targets after an offline finish** were read from the server while changes were still queued, so the queued sets were missed. It now uses the offline view and the outbox, and checks errors.
- **Edit Workout:**
  - A number still being typed was lost when tapping Done or Back on iOS/Android (the header doesn't blur the input). It's now saved, including cardio fields, before the PR rebuild.
  - Remove Photo while offline looked done but went to the empty device store, so the photo came back. It's now queued. Photo save errors are shown.
  - A failed set read showed exercises with no sets, and Add Set then reused set 1. It now shows an error.
  - Replacing strength ↔ cardio kept the old numbers (the logger already fixed this).
  - An added exercise could share an order with another and swap on reload.
- **Routine editor:**
  - The name and description came only from the URL, so a web reload showed an old name, and saving the name wrote the stale description back. It now loads the saved routine and saves only changed fields. Done stays in edit mode if the save fails.
  - Add Set on a second exercise was dropped while the first was saving (one shared guard).
  - A failed set read now shows an error.
- **Read cache:** a read that started before sign-out could write the old account's data into the fresh cache.
- **Exercise charts** scrolled the y-axis labels out of view (they opened on the newest sessions inside a horizontal ScrollView). The chart now scrolls itself with the axis pinned, without the blank gap after the last point. Strength and cardio.
- Accessibility labels on Edit Workout and routine editor inputs, remove-set, options and the warm-up toggle.

### New / UX
- **RPE per set (like Strong/Hevy).** Tap a set number → RPE 6–10. The row shows an `@8` pill, and PREVIOUS shows last time's RPE (`135 × 8 @8`). It's stored in the existing `session_exercise_sets.effort_level` column, so no schema change.
- **History cards show sets and the best set** per exercise: "3 × Bench Press   180 lbs × 6" (like Strong). Share uses the same lines.
- **Empty workout:** a "Get started" hint and a filled Add Exercise button.

### Needs Yams's decision or check
- **RPE is whole numbers only** (6–10), because `effort_level` is `int4`. If you want 7.5 / 8.5 / 9.5, change the column to `numeric(3,1)` and I'll add the half steps.
- **Routine editor "Cancel"** only reverts the name and description; set edits are saved as you go. Should it be relabelled "Back", or should Cancel undo set edits too?
- **Schedule:** from now on this runs once a week on Wednesday (changed at your request).
- **Still open from earlier runs:**
  - Should warm-ups count toward PRs?
  - `completed = null` counts as done.
  - `routines.routine_order` isn't in `supabaseSchema.md`.
  - Offline routine edits are refused rather than queued.

### Not done / ideas for next run
- Inserts still aren't idempotent: if an insert reaches the server but the reply is lost, the retry adds a duplicate row. A client-generated UUID column with upsert would fix it (schema change).
- A photo added on the summary screen while the offline workout is uploading can miss the server copy (narrow race).
- RPE in Edit Workout and on exercise detail.
- Swipe-to-delete set rows, share image for Workout Complete, supersets.

## 2026-11-18 (Wed)

Build status: `tsc` is clean, `npm run lint` shows 0 errors and 0 warnings, `jest` passes 378 tests in 45 suites (up from 365 in 44), and `expo export -p web` builds. I checked the changed screens in a headless browser at phone width, in light and dark, in local mode. I used touch emulation for the swipe. A read-only subagent audited the screens earlier runs hadn't covered. Two more reviewed this run's diffs, and I fixed what they found.

### New / UX
- **Swipe a set row left to delete it** (like Strong/Hevy).
  - The swipe shows a red Delete button. You tap it to delete, so a stray swipe can't lose a set.
  - It uses `ReanimatedSwipeable` from `react-native-gesture-handler`. That package and Reanimated were already in package.json. The app root is now wrapped in `GestureHandlerRootView`.
  - On web it only works on touch screens. With a mouse, a drag that starts on the tick box still clicks it when released. Mouse users can still use Remove Set in the set menu.
  - Checked: a touch swipe opens the row and deletes the set, a swipe that starts on the tick box doesn't tick it, and scrolling up and down from a row still works.
- **Workout Complete compares with last time** (like Strong).
  - Each exercise shows its change since the last time you did it: "+200 lbs vol" in green, or "+2 reps" for bodyweight work.
  - The Volume tile shows "▲ 6% vs last time". It only counts exercises that have a last time, so a new exercise doesn't count as +100%.
  - It uses the PREVIOUS-column sets the logger already loads, so there are no extra requests.
- **The rest timer shows the next set:** "Next: Barbell Bench Press · Set 1 · 95 lbs × 8" (like Hevy).
  - It looks at the exercise you just did, then the ones after it, then goes back to any skipped sets.
  - When everything is done it says "All sets done · Finish when ready".
- **Edit Workout: tap a set number** to get Mark as Warmup, RPE 6–10 and Remove Set, the same menu as the logger. The badge shows the RPE (`@8`).
  - Exercise detail history lines show RPE too ("135 lbs × 8 reps @8").
- **Routine editor: move exercises up and down.** The logger could already reorder, but routines couldn't. Moves are saved straight away (like set edits), one at a time. If a save is refused, for example offline, the screen reloads what's really stored.

### Bugs fixed
- **Password reset link tapped while the app was already open:**
  - It showed a spinner forever, or treated the old link that had cold-launched the app as expired. This is because `Linking.useURL()` only starts listening after the screen mounts, and expo-router mounts the screen in response to that very link.
  - The root layout now records incoming links before any screen mounts (`utils/incomingUrl.ts`).
  - If no link arrives within 15 s, the screen falls back to an error with Back to Sign In.
  - Tapping the same link a second time now says it's already been used.
- **Rest notifications:**
  - On web they can't be scheduled, and every completed set threw an unhandled error. The Notifications toggle is now hidden on web.
  - While the workout screen is open, the system banner and sound no longer double up with the in-app banner. When the workout is minimized, the system banner is still the cue.
  - Turning notifications off now cancels one that's already scheduled.
- **The Android back button** now closes the Settings sheets (Units, Rest Timer, Appearance, About, account changes), the help sheets, and the Discard/Delete confirmations.
- **Explore:** the back button, iOS swipe-back or browser Back on a program's page used to leave Explore entirely. It now goes back to the program list (the page is now `/explore?program=<id>`). After importing, "Got it" goes Home.
- **Home:** an error thrown while starting a routine used to leave every Start Routine button disabled. A failed routine load used to spin forever.
- **Sign-up:** when Supabase requires email confirmation, the message now says to check your email. Before, it said "you can now sign in", which then failed.
- **Edit Profile:** text typed before Cancel came back looking saved. It now resets to what's saved.
- **Search:** "ohp" now finds Barbell/Dumbbell Shoulder Press. "bw" now finds bodyweight moves.
- **Plate calculator:** a typo like 100000 used to freeze the screen drawing thousands of plates. Targets are now capped at 1500 lbs / 700 kg.
- **Bodyweight program:** Plank (timed) was imported as "30 reps". It's swapped for Dead Bug and Hanging Leg Raise.
- **Smaller fixes:**
  - The Rate dialog's "Rate Now" button did nothing. It's now "Send Feedback", since the app isn't in the stores yet.
  - The About sheet now shows the real app version.
  - Screen-reader labels added to setting rows, the notifications switch, the minimized workout bar and its discard button, and the routine header buttons.

### Needs Yams's decision or check
- **Swipe-to-delete on a phone build.** It needs the gesture-handler native module. That module is in package.json, but please check swipe on a real iOS or Android dev build before merging.
- **Swipe is off for desktop mouse users** on web (see above). Say if you want it on anyway.
- **"Vs last time" compares working-set volume, leaving out warm-ups.** Workout Complete's total Volume figure includes warm-ups, as before.
- **The routine editor's "Cancel" also doesn't undo reorders.** This is the same open question as set edits from 11-13: relabel it "Back", or make Cancel undo everything?
- **Still open from earlier runs:**
  - RPE is whole numbers only (int4).
  - Should warm-ups count toward PRs?
  - `completed = null` counts as done.
  - `routines.routine_order` isn't in `supabaseSchema.md`.
  - Offline routine edits are refused rather than queued.

### Not done / ideas for next run
- **"Last time" (the PREVIOUS column and the new comparison) can be ambiguous.** If last session had the same exercise twice, `getPreviousSessionSets` picks one of the two at random (`limit(1)` on a tied `created_at`). It should skip the comparison or merge both.
- **The logger's `moveExercise` doesn't queue its moves** like the routine editor's now does. Two quick moves on a slow network could overlap.
- **Replacing an exercise in a routine doesn't refresh the offline copy** of the routine until Home reloads.
- Outbox support for routine edits.
- Idempotent inserts (a client UUID column).
- A share image for Workout Complete.
- Supersets.

## 2026-11-25 (Wed)

Build status: `tsc` is clean, `npm run lint` shows 0 errors and 0 warnings, `jest` passes 398 tests in 48 suites (up from 378 in 45), and `expo export -p web` builds. I checked the changed screens in a headless browser at phone width, in light and dark, in local mode with about 10 weeks of seeded Push/Pull/Legs workouts (Legs has two squat blocks). A read-only subagent audited the 11-13 sync code. A second one reviewed this run's diff, and I fixed what both found.

### Bugs fixed
- **Same exercise twice in a workout (heavy + back-off squats):**
  - **PREVIOUS column:** when last workout had two blocks, one was picked at random. `getPreviousSessionSets` now returns every block in order (`instances`), and today's Nth block pairs with last time's Nth (`utils/previousInstances.ts`).
  - **Workout Complete** skips "vs last time" when last time had two blocks, since there's no like-for-like total.
  - **Exercise detail** showed each block as its own session: two cards per day in random order, a chart zig-zagging between the top and back-off weights with the same date twice, and per-block Best Volume. Blocks are now merged into one session, which matches how PR volume is already computed.
- **Offline sync** (found by the audit):
  - **A workout could upload twice.** If the app was killed after an upload but before the queue was trimmed, start-up forgot the local→server mapping. The next sync then uploaded it again. The mapping is now kept while the workout is still queued.
  - **Signing out mid-sync left "Syncing…" on screen** until the app restarted.
  - **Outbox and sign-out:**
    - A change uploading at sign-out that then failed stayed in the queue and replayed under the next login, where row-level security lost it. It now goes back to its own account's parked list. Both lists are written in one `multiSet`.
    - If the same account signs back in mid-upload, the change is reclaimed. It isn't run twice, and its dependants aren't dropped.
  - **Queued changes dropped after a ~8 minute outage.** Five 5xx failures dropped a change, and the 30 s → 5 min backoff used those up quickly. A change is now given up only after 5 failures spread over at least an hour.
  - **PR rebuilds:**
    - They were blocked for good by another account's queued workout.
    - They could run under a different login and throw away the list of records to fix.
  - **A sync started by a different account** no longer joins the old account's run.
- **Logger:** Move Up/Down saves run one at a time, like the routine editor's.
- **Routine editor:** replacing or removing an exercise refreshes the routine's offline copy.

### New / UX
- **Last time's exercise note in the logger:** "Last time: Belt on, safety pins at 4" under the name when today's note is empty. Tap **Use** to copy it. Notes are paired per block like the sets. No extra requests.
- **Warm-up Sets in the routine editor** (exercise ••• menu), the same ramp as the logger's. Running it again replaces the routine's warm-ups. Opening an exercise's menu now dismisses the keyboard, so a target still being typed is saved first.
- **Profile history month headers:** "NOVEMBER · 11 workouts" (the year shows for past years).
- **History filter empty state:** with the Strength/Cardio filter on and nothing matching, it now says "No cardio workouts", not "No workouts yet".

### Needs Yams's decision or check
- **Outbox give-up window is 1 hour.** A change failing with 5xx or auth errors is retried for at least an hour before it's dropped. While it's stuck, later changes from this device wait behind it. Longer means less data loss in a long outage; shorter means less waiting behind a change that will never succeed.
- **Still open from earlier runs:**
  - Please try swipe-to-delete on a real dev build.
  - Routine editor "Cancel" vs "Back".
  - RPE is whole numbers only.
  - Should warm-ups count toward PRs?
  - `completed = null` counts as done.
  - `routines.routine_order` isn't in `supabaseSchema.md`.
  - Offline routine edits are refused rather than queued.

### Ideas for next run
- **Top Lifts, the history PR pill and Records** may still treat two blocks of one exercise separately. Check them against the new merge.
- **The exercise chart's leftmost x-axis label** is clipped ("ct 26") when the chart opens scrolled to the newest sessions.
- **Idempotent inserts** (a client UUID column). This needs a schema change.
- Share image for Workout Complete.
- Supersets.

## 2026-12-02 (Wed)

Build status: `tsc` is clean, `npm run lint` shows 0 errors and 0 warnings, `jest` passes 413 tests in 51 suites (up from 398 in 48), and `expo export -p web` builds. I checked the changed screens in a headless browser at phone width (360/390/430), in light and dark, in local mode with about 10 weeks of seeded Push/Pull/Legs workouts. A read-only subagent audited Home, the Resume bar, Workout Complete, Records and the exercise picker. A second one reviewed this run's diff. I fixed what both found, except where noted below.

### New / UX
- **Exercise chart: tap a point to see that workout** (like Strong).
  - A readout above the chart shows the newest workout by default: "Latest · Thu, Nov 26 · 235 lbs · Top set 235 lbs × 5", plus the change from the workout before ("▲ 5 lbs").
  - Tapping a point switches the readout to that workout and highlights it with a strip.
  - Volume shows sets and reps. Est. 1RM shows the set it came from.
  - The points come from `utils/progressPoints.ts`, which replaces the inline chart code.
- **Ticking a set fills each blank box from last time** (like Strong/Hevy). Before, only a completely blank set was filled. Typing just a new weight and ticking saved the set with no reps, so it had no volume and no PR, even though the reps box showed last time's 5.
- **The exercise chart's first date label is no longer clipped** ("ov 2"). The point spacing is now fitted to the width, so the window opens with its left edge between two dates (`alignedChartSpacing`).
- **Records:** older PRs show the year ("Dec 2, 2025").
- **Finish** shows "Saving…" while it runs.

### Bugs fixed
- **A dead Resume bar.** If a workout was discarded or finished on another device, Resume showed "Session not found" but kept the bar. Every Start button then led back to that workout until the app restarted. The bar is now cleared when the workout is definitely gone or finished. A gone workout means signed in plus Supabase's no-row error, or a local workout the device store doesn't have. An offline cache miss keeps the bar.
- **Home could create two workouts.** Quick Start and Start Routine had separate double-tap guards, so tapping both on a slow network started two workouts. They now share one guard, and each disables the other.
- **Starting right after launch** could miss an unfinished workout, because the Resume bar only fills in once the start-up lookup returns.
  - Start now checks the store first and offers Resume instead.
  - The start-up lookup no longer replaces a workout opened while it was in flight.
- **Swiping back while Finish was saving** lost the Workout Complete screen. Leaving is now blocked while Finish runs, for at most 15 s, so a stalled connection can't trap you. Browser Back on web can't be blocked.
- **Finish now scores the sets after the last typed value is saved.** In practice ticked sets are read-only, so the audit's "100 → 120 then Finish" case can't be reached today. This guards against future changes.
- **Exercise picker:** after picking with the Chest/Strength filters on, the next Add Exercise was still filtered, which hid everything else. Picking or closing now resets both filters.
- **Resume bar:** a bad `start_time` no longer shows "NaN:NaN".
- **Screen readers:** the routine card and the Resume bar are each a single element, which hid Start Routine, the options button and Discard. These are now offered as accessibility actions, and the inner buttons have labels.
- **Checked and already fine:** Top Lifts, the history PR pill (`prCountsBySession`) and PR detection all merge two blocks of the same exercise. That was last run's open question.

### Needs Yams's decision or check
- **Check the chart spacing fix on a phone.** The geometry was measured on web. The reviewer thinks native scroll width may differ by about the point radius, which would leave the first label slightly off.
- **Chart focus on swipe.** gifted-charts focuses a point when a touch starts. Swiping sideways through history can therefore move the readout to the point under your finger, and it stays there. I left this as is.
- **Volume includes warm-ups,** on the chart and the readout, as before. Est. 1RM leaves them out.
- **Still open from earlier runs:**
  - Outbox give-up window.
  - Please try swipe-to-delete on a real dev build.
  - Routine editor "Cancel" vs "Back".
  - RPE is whole numbers only.
  - Should warm-ups count toward PRs?
  - `completed = null` counts as done.
  - `routines.routine_order` isn't in `supabaseSchema.md`.
  - Offline routine edits are refused rather than queued.

### Ideas for next run
- A share image for Workout Complete (needs `react-native-view-shot`, plus `expo-sharing` on native).
- Supersets.
- Idempotent inserts (a client UUID column). Both need schema changes.
- A time-range toggle (3M / 1Y / All) on the exercise chart.

## 2026-12-09 (Wed) — backfilled on 12-16

That run committed its work but didn't add a log entry. This is reconstructed from its commit messages.

- **Logger cardio rows:** "5,2" is read as 5.2 km. A rounded distance (5000 m shown as 3.11 mi) is no longer re-saved as 5005 m. Ticking fills each blank box from last time.
- **Logger reliability:** a failed load shows Try Again instead of editable empty lists. Re-reads after Add Set / Warm-up Sets keep ticks that are still saving. Warm-up Sets uses a weight still being typed. Rest Off stops the previous exercise's rest. Edit Workout's Add Set copies the last set instead of adding an empty set already marked done.
- **Logger performance:** set rows are memoized, so the per-second rest timer no longer re-renders ~30 swipe wrappers.
- **Exercise chart:** 3M / 6M / 1Y / All range chips, with the change over the range.
- **Profile:**
  - Cardio Summary is computed from the history already loaded, so it works offline.
  - Activity chart has 3M / 6M / 1Y ranges and a per-week average.
  - Fixes from a screen audit: filter chips, reload after Settings, routine editor quiet refresh, share fallbacks, Delete Account progress, screen-reader labels.

## 2026-12-16 (Wed)

Build status: `tsc` is clean, `npm run lint` shows 0 errors and 0 warnings, `jest` passes 462 tests in 60 suites (up from 437 in 56), and `expo export -p web` builds. I checked the changed screens in a headless browser at phone width (390), in light and dark, in local mode with about 10 weeks of seeded workouts.
- A read-only subagent audited Edit Workout, the picker, Settings, exercise detail and the modals.
- A second one audited the history, summary and set-row components.
- Two more reviewed this run's diffs.
- I fixed what they found, except where noted below.

### New / UX
- **Edit, rename or delete your custom exercises** (exercise picker → pencil on a Custom row).
  - Edit the name, muscle and equipment, or delete the exercise.
  - A rename also updates the routines, past workouts and records that keep a copy of the name.
  - The type can't change, because logged sets depend on it.
  - Delete keeps history and routines.
  - Until now, custom exercises could be created but never fixed or removed.
- **Export Workouts (CSV)** in Settings → Data (like Strong/Hevy).
  - One row per done set, in the app's units, with notes, RPE and warm-up/working.
  - On web it downloads `summit-workouts-YYYY-MM-DD.csv`.
  - On iOS/Android it opens the share sheet with the CSV text, and refuses very large histories rather than failing.
- **Home: "Last workout · Repeat" card** under Quick Start.
  - It shows when the newest workout wasn't from a routine.
  - Repeat starts the same exercises and sets, with last time's numbers in PREVIOUS.

### Bugs fixed
- **Avatar and progress-photo uploads were broken on web.** The browser saved the text "[object Object]" as the image. The upload now sends the real image file (`utils/uploadBody.ts`).
- **Back and Done did nothing on web after a reload or shared link.** This affected Edit Workout's Done, exercise detail, Settings, Records, Account, the routine editor, Explore and the logger. `utils/nav.ts` `goBack()` now falls back to a parent screen.
- **Editing a past run never fixed its records.** Only strength records were rebuilt, so "Longest 50 km" stayed after fixing a typo. `rebuildRecords` now rebuilds cardio records too, dated from the run that set them.
- **Edit Workout:**
  - Two quick Add Set taps saved the same set number.
  - Add Set copied the old weight while a new one was still being typed, and drifted 225 lb to 225.09 in kg mode.
  - A failed load showed a blank, editable workout; it now shows Try Again. Errors show under the header and can be dismissed.
- **Exercise picker:** a double tap added the exercise twice, or replaced and then added.
- **Exercise detail:**
  - A failed load looked like "No history yet"; it now shows Try Again.
  - Best Weight kept a fixed typo; it now follows the history, unless workouts are still waiting to upload.
- **History PR trophy** now counts volume PRs, matching Workout Complete.
- **Cardio:**
  - The warm-up "W" was invisible in light mode.
  - Time boxes couldn't be emptied with backspace (logger, routine editor, Edit Workout).
  - Sets under a minute showed "0m".
- **Smaller fixes:**
  - Progress photo picker errors are no longer silent.
  - Repeat and Save as Routine say why they failed.
  - Workout Complete no longer shows "0 lbs" as a best set.
  - Screen-reader labels added for the photo viewer, calendar plurals and Top Lifts "same".

### Needs Yams's decision or check
- **Native CSV export shares text, not a file.** A real `.csv` attachment on iOS/Android needs `expo-file-system` + `expo-sharing`, which are new native modules and need a dev-client rebuild. Want them added?
- **Renaming a custom exercise rewrites the stored names** in `routine_exercises`, `session_exercises` and `personal_records.exercise_name`. That last column is per `supabaseSchema.md`; if it doesn't exist, the rename still works and only logs an error. Workouts still waiting to sync upload with the old name. An open logger keeps the old name until it's reopened.
- **Please check photo upload on web against the real Supabase bucket.** I couldn't test it here, since there's no backend in this environment.
- **Still open from earlier runs:**
  - Outbox give-up window.
  - Try swipe-to-delete on a real dev build.
  - Routine editor "Cancel" vs "Back".
  - RPE is whole numbers only.
  - Should warm-ups count toward PRs?
  - `completed = null` counts as done.
  - `routines.routine_order` isn't in `supabaseSchema.md`.
  - Offline routine edits are refused rather than queued.

### Ideas for next run
- **The history card trophy doesn't count cardio PRs yet.** Workout Complete does (distance, pace, duration).
- **The Last workout card ignores workouts finished offline that haven't synced yet.** It could merge them from the pending queue.
- **Workout Complete's cardio row sits under "BEST SET"** but shows the exercise's totals.
- `workout-edit`: send every state change through `applyExercises` so the ref never lags.
- Share image for Workout Complete, supersets and idempotent inserts (these need new deps or schema changes).
