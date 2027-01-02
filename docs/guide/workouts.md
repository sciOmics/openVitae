# Workouts

Strength training in openVitae starts from **templates**: the sets you plan to do, in order. You start one at the gym, fill in what you actually did as you go, and finish. The workout is saved as an activity with all its sets, and your progress builds from there.

## The exercise library

**Workouts → Exercise library** holds every exercise your templates can use. A new account starts with nearly seventy common ones. For each exercise, you can set:

- **How the load is counted:** a weight (one bar, or each of a pair of dumbbells or kettlebells), a level (a cable stack's pin or a band), or no load (bodyweight).
- **What a set counts:** repetitions or time, done once or on each side.
- **The muscles it works:** the main ones, and those that help. This drives the sets-per-muscle view under Trends.
- **A unit of its own:** for example kilograms for kettlebells, even if you lift in pounds.
- **How hard each set was:** reps left, RPE, easy/moderate/hard or none, if it should differ from Settings → Workouts. A farmer's carry, say, might be easy/moderate/hard, or not rated at all (see [How hard was it?](#how-hard-was-it)).
- **Rest after a set:** its own rest timer length, or **Off**, if it should differ from Settings → Workouts.

Add your own exercises here too. An exercise you no longer use can be archived, which keeps its history.

## Templates

<img src="images/template.png" width="300" alt="Editing a template: its name, type, rotation group and sets in order">

**Workouts → New template** creates one. A template is a list of sets, done top to bottom: **each line is one set**. For three sets of bench press, add bench press three times. Each line can carry a target: repetitions or a time, a weight (in kilograms or pounds) or a level.

A line can also have a **note**: how to set up, a cue to remember, or a link to a video. Choose **Add a note** in the line's menu. It's shown under the exercise's name while you do it, in the list and when you follow along, with links you can tap. A note on any of an exercise's sets shows once for all of them, so one on the first set is enough; **Duplicate** copies it anyway. Notes stay with the template and aren't saved into your logged sets.

The **rotation group** lets templates take turns. Put "Upper" and "Lower" in the same group, and a weekly plan's slot for that group suggests the one you did least recently. To have it suggested everywhere, turn on **Suggest the next workout** in Settings → Workouts: the template is then marked **Up next** on Workouts, and a **Start** button on Home starts it. It's off until you turn it on.

### A workout from the coach

With the [coach](coach.md) set up, **Ask the coach** at the top of Workouts drafts a workout from what you ask for: "45 minutes of upper body with dumbbells", say, or "a stretching routine for tight hips". It picks exercises from your library, with sets, reps or times, and weights based on what you've lifted lately. Anything it suggests that isn't in your library is left out and listed. Rename it if you like, then:

- **Start now** to do it once, without keeping it as a template.
- **Save as template** to keep it, and edit it like any other.

## Logging a workout

<img src="images/workouts.png" width="300" alt="The Workouts screen with a template marked Up next">

Start a template from Home, where **Start** opens the next one of your rotation straight away, or from **Workouts → Start**. Choose **Empty workout** to build one as you go.

<img src="images/workout-session.png" width="300" alt="A workout in progress: a card per exercise, a line per set with last time, weight and reps, and how hard each set was">

A workout has the screen to itself: the tab bar makes way for a bar with **Finish workout**. To leave it running, tap **openVitae** at the top; Home then offers to **Resume** it.

Each exercise has a card, and each set a line: its number, what you did last time (or the template's target), the weight and the reps, and a check mark. The weight and reps start as last time's; change them to what you did, then tap the check mark to mark the set done. A rest timer starts above the Finish bar, its ring running down until the next set; **−** and **+** take off or add 15 seconds, and **Skip** ends it. How long it runs, or whether it runs at all, is set in Settings → Workouts, and can differ for an exercise (see [The exercise library](#the-exercise-library)).

**Pause** at the top stops the workout's clock and any rest, for a phone call or a break; **Resume** carries on where they were. Paused time isn't counted in the workout's length.

When the sets came from last time, a button such as **+2.5 kg** (or **+5 lb**) beside the exercise's name adds a step to the sets still to do, for when last time went well.

### How hard was it?

When you mark a set done, a row of choices opens under it. What they are depends on how you rate that exercise (Settings → Workouts for all of them, or each exercise's own setting):

- **Reps left**, the usual way: **Easy** (four or more left), **3 left**, **2 left**, **1 left**, or **To failure** (you couldn't have done another).
- **RPE:** from 6 to 10, in half steps from 7. 10 is to failure.
- **Easy, moderate, hard:** how it felt. Holds and carries, which have no reps to leave, are rated this way unless you choose otherwise.
- **None:** no choices at all.

Pick one, or carry on and ignore it: rating is optional. **How hard?** under a done set rates it later, and tapping a rating changes it (tap the chosen one again to take it off).

Next time, the exercise's card says what to aim for, from the hardest set you rated:

- **Every set with 3 or more left** (RPE 7 or less, or easy): go up a step, such as "Easy last time: try 22.5 kg". The **+2.5 kg** button is filled in, ready to tap. Without weights, it suggests more reps, a harder level or holding longer.
- **1 or 2 left** (RPE 8 to 9, or moderate): keep the weight and aim for a rep more.
- **To failure** (RPE 9.5 or 10, or hard): stay at that weight until it feels better.

It's only a suggestion: nothing changes until you change it. Ratings show beside each set on the workout's page, the hardest one of each workout in the exercise's history, and the coach can see them too.

- **Add a set** under an exercise's sets adds one more like the last.
- **Slide a set to the left** to show **Delete**, or slide it all the way across to delete it at once. A message offers **Undo**.
- The **⋯** menu on an exercise can remove it, all its sets together.
- **Add exercise** at the bottom adds an exercise from the library.

There are two ways to work through a workout:

- **All sets:** every set on one screen, to fill in in any order.
- **Follow along:** one set at a time, with a countdown for timed sets (left then right for sets done on each side) and an optional sound.

When you're done, choose an effort from 1 (very easy) to 10 (all out), add a note if you like, and tap **Finish workout**. Sets you didn't mark done are left out; openVitae asks first. To stop without saving, tap **Cancel** at the top of the workout; openVitae asks first, then throws it away. A workout you left without finishing waits on the Workouts screen, with **Resume** and **Cancel**. If the workout beat any of your bests, its page says which, one per exercise.

### Without a connection

The workout is saved on your phone after every change, so a gym without reception is no problem. You can also start one there: templates and exercises are kept on the phone, and a template starts from its targets when what you did last time can't be fetched. If your phone is offline when you finish, the workout is saved by itself once it's back online. If the server can't be reached, tap **Finish workout** again later. Either way, the workout ends when you first tapped Finish, nothing is lost, and nothing is saved twice. If you leave the workout screen, Home offers to **Resume** it.

### Fixing a workout later

Open the workout from **Activities** and choose **Edit sets** to correct weights, repetitions or the sets themselves.

### Sets from a watch

A strength workout recorded on a watch, imported or synced from Garmin Connect, brings its sets with it, so a session you didn't log in the app still shows what you did. If you did log it in the app, your sets stay and the recording adds its heart rate and time. See [Activities](activities.md#recordings-from-a-watch-or-another-app).

## Your progress

<img src="images/strength-trends.png" width="300" alt="Strength trends: weeks in a row, workouts a week, and sets per week">

**Workouts → Trends** shows:

- how many weeks in a row you've trained, and how many workouts a week on average;
- sets per week overall and by kind (push, pull, legs, core);
- sets per muscle, where a set counts once for its exercise's main muscles and half for the muscles that help.

Open an exercise from the library, or from a workout's sets, to see its history: your best sets, your estimated one-rep maximum over time, and your personal records.

Lift goals ("bench press 80 kg") use the same estimated one-rep maximum; see [Goals](plans-races-and-goals.md#goals).
