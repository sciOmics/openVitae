# Activities

Activities are everything you do: runs, rides, swims, classes, hikes and strength workouts. They come from three places: typed in by hand, recordings from a watch or app, and Garmin Connect. openVitae recognises when two of them are the same session.

<img src="images/activities.png" width="300" alt="The Activities screen: this week's activities with their effort">

**Activities** lists them by week, with each week's count, distance and time, half a year at a time: **Show earlier** at the bottom goes back another half year. The search box finds activities from any time by the words in their title, notes or place; give several words to find only those with all of them. The chips filter by kind (cardio, strength, martial arts and so on); **Plan** switches to [the plan](plans-races-and-goals.md#the-plan).

## Logging an activity by hand

For something quick, the **Activity** button on Home takes the type, duration, distance and effort of something you did today. **Log activity** on Activities takes the type, a title, the date and start time, and whatever you know. That can be the duration, distance and climb, average and maximum heart rate, cadence, calories, the weather, where it was and on what terrain, your shoes or bike, and notes.

A duration has a box each for hours, minutes and seconds, so a phone's number keypad is all you need. Leave a box empty for none, and minutes past 59 carry on into hours: 90 minutes is 1:30:00. Round lengths, and times in a template's timed sets, have minute and second boxes; fuel times, hours and minutes. In a workout's timed set, such as a plank, there's room for one box: a plain number is seconds (60 is a minute), and 1.30 is 1:30.

Give each activity an **effort** from 1 (very easy) to 10 (all out). Training load is effort times minutes, so activities without one don't count toward it; see [Load and recovery](insights.md#load-and-recovery).

If none of the activity types fits (say, climbing or paddle boarding), add your own under [Settings](settings-and-security.md#your-own-activity-types-and-measurements).

## Recordings from a watch or another app

**Activities → Import** takes FIT, GPX and TCX files, or `.zip` and `.gz` files of them, including whole-account exports. Each recording becomes an activity with its laps and second-by-second samples, and openVitae keeps the original file. The activity's type comes from the sport in the file, or from a watch profile named like one of your activity types. A recording made abroad keeps the time zone where it started (from its position, or the watch's clock indoors), so a run abroad shows its local time and day. Your default shoes are added for the type.

A strength workout recorded on a watch brings its sets: each exercise, its repetitions, weight and time, in order. Exercises are matched to your library by name; one the library doesn't have is added for you, and a set the watch couldn't name becomes "Exercise from your watch", to rename later with **Edit sets**. If you logged the sets yourself, yours stay and the watch only adds its heart rate and time.

For a large batch, such as years of recordings, ask whoever runs the server to put them in its import folder; see [Deploying](../DEPLOYMENT.md#8-recordings-from-a-watch-or-app-optional).

### When a recording matches something you logged

If you logged a session by hand and then import its recording, they become one activity. They're treated as the same session when their times overlap, or, for one logged without a start time, when they're on the same day and their distances are within 5% of each other. The recording fills in the measurements; your effort, notes, gear and type stay.

If openVitae joins two that weren't the same session, open the activity and choose **Separate** next to the recording. Both become activities of their own again, and the one you logged by hand gets back what it had.

## The activity page

<img src="images/activity.png" width="300" alt="A run with a recording: its numbers and the route">

Tap an activity to see:

- its numbers: distance, time, pace or speed, climb, heart rate, cadence and calories;
- for a run with heart rate, its aerobic efficiency and how much the heart rate drifted;
- the route, drawn from the recording. No map service is involved, so your routes never leave the server;
- pace (or speed), heart rate and elevation charts, which share the point you're touching;
- splits for each kilometre or mile, and the laps the device recorded;
- time in each of five heart-rate zones, from your maximum heart rate (set in Settings, or estimated from your age);
- the weather, if you've turned that on;
- the sets of a strength workout (**Edit sets** to correct them), fuel taken, related symptoms, and the original files to download.

**Edit** changes anything you typed in.

## Garmin Connect

**Settings → Garmin Connect** links your account. Sign in with your Garmin Connect email and password, plus the code Garmin sends if you use two-step verification. The password goes to Garmin and isn't stored.

From then on, about once an hour (or when you tap **Sync now**), openVitae fetches:

- new activities, as their original FIT files, matched with anything you logged by hand as described above;
- daily numbers: resting heart rate, heart rate variability, sleep and its score, Body Battery, stress, steps, VO2 max, training readiness and energy burned. A reading you enter yourself always wins over the watch's, and replaces it if the watch's came first;
- which shoes you picked for an activity in Garmin Connect, when your gear here has that name or alias;
- once a day, Garmin's **training status** (Productive, Maintaining, Overreaching…) and its **race predictions**, shown beside openVitae's own on **Load and recovery** and **Running**.

Under **Daily numbers** you can untick anything you don't want, such as stress or Body Battery, and the same for Garmin's training status and race predictions. What's unticked isn't fetched any more. Whatever already came in stays until you choose **Remove what's already in**, which deletes only what came from Garmin: readings you entered yourself stay. Tick one again and it comes in from the next sync; fetch history to fill in the days before.

A new link fetches the last 30 days. To go further back, pick a day under **Fetch history since**, and a batch arrives at each sync.

Garmin offers no official access for individuals, so this uses the same sign-in as Garmin's own app. If Garmin changes something and syncing stops, the card says so. Files exported from Garmin Connect can always be imported instead.

## Weather

Turn on **Look up the weather for activities with a route** in Settings, and each new recorded activity gets the conditions at its start: temperature, how it felt, humidity, wind and rain. Only the area where you started, rounded to about 10 km, and the time are sent to the weather service (Open-Meteo).

## Gear

**More → Gear** tracks shoes, bikes and anything else that wears out:

- **Distance** adds up from the activities that use it, plus a **Starting distance** for gear that isn't new.
- **Replace after** sets the distance at which shoes are worn out. Home warns you when you're close, and so can a [notification](notifications.md). **Retired on** takes gear out of use and keeps its history.
- **Default for** picks gear automatically for types of activity, such as your road shoes for runs.
- **Other names** are names the same gear goes by elsewhere, such as the one you gave it in Garmin Connect.
- Two entries for the same pair can be **merged**: the activities move to the one you keep.

## Fuel

**More → Fuel** is your fuel library: gels, chews, bars, drink mixes and real food, with their carbohydrate, sodium, caffeine and calories per serving, plus your rating and whether you'd buy it again.

On an activity, the **Fuel** card records what you took and when: something from the library, or anything else with its carbohydrate. It shows the totals and carbohydrate and sodium per hour, and what you took counts toward that day's food. To plan fuel for a race, see [Fueling plans](plans-races-and-goals.md#fueling-plans).

## Journal and symptoms

**More → Journal** keeps notes on how things are going, in your own words: sleep, energy, a recovery, how training felt. **Write** adds an entry for a day (today at first), and a day can have several; tap an entry to change or delete it.

**Log symptom** on the same screen records aches, injuries, illness and fatigue: what it is, where, how bad (from 1, barely, to 10, the worst), and when it started and ended. Ongoing symptoms show at the top of the journal and past ones below the entries. A symptom's page shows what came before it, such as your load and longest run in the weeks leading up to it, to help spot causes.
