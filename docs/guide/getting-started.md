# Getting started

## Your account

The first time you open openVitae, it asks you to create the account that owns the server: the setup code from the server's log (so nobody who finds the server before you can claim it; see [Deploying](../DEPLOYMENT.md#5-first-run)), your name, a username and a password of at least 12 characters (a few words strung together work well). You also agree to the [disclaimer and terms of use](../DISCLAIMER.md): openVitae isn't medical advice, and comes with no warranty. After that, nobody else can sign up; the owner can invite people, who agree to the same terms when they make their account. An account made before the terms existed is shown them once, at its next visit.

## The welcome steps

Right after you create your account, a few short steps help you set things up. Each step is saved when you leave it, **Skip for now** jumps straight to the app, and everything can be changed later.

<img src="images/welcome.png" width="300" alt="The first welcome step: time zone and units">

1. **How you measure:** your time zone (which decides when a day starts), and whether you use kilometres or miles, kilograms or pounds (separately for your body and for lifting), Celsius or Fahrenheit, and whether weeks start on Monday or Sunday. Also whether the app is light, dark or follows your phone.
2. **What you track:** workouts, activities and body weight are always there; running insights, food and goals start ticked and the rest unticked. Tick what you use and untick what you don't: what's left out stays out of the menus and Home, and Settings → Screens turns it on at any time, along with measurements such as body fat and waist.
3. **About you:** your birth date, height, maximum heart rate if you know it, and today's weight. They're all optional. They make heart-rate zones, BMI and your weight trend work from the start; without a maximum heart rate, it's estimated from your age.
4. **A goal:** a body weight to reach, if you like. Goals for a race time, a distance or a lift are on the Goals page.
5. **Where your data comes from:** shortcuts to linking Garmin Connect, turning on two-factor sign-in and importing files.

## The app on your phone

openVitae is a web app that installs like any other app:

- **iPhone:** open the address in Safari, tap Share, then **Add to Home Screen**.
- **Android, including GrapheneOS:** open the address in the browser, open its menu (⋮), then **Install app** or **Add to Home screen**.

Once installed, it opens full screen from its icon. It starts quickly even on a poor connection, and a workout you're logging is kept on the phone until it reaches the server.

### Without a connection

The app keeps a copy of what it needs on your phone: your profile, templates and exercises, supplements, recent foods and what Home shows. When it can't reach the server, because you have no signal or the server is down, it opens from that copy, and a cloud with a line through it shows in the header; tap it to see what that means. As soon as the server can be reached again, it fetches everything afresh.

Meanwhile you can still:

- log a workout, from a template or from scratch;
- weigh in and add readings on the Body tab;
- tick off supplements on Home;
- log food you've had before, or a quick entry.

These changes wait on the phone, counted on the cloud in the header (tap it for the list), and are sent in order once there's a connection, even if the app was closed in between. The cloud shows a check for a moment once they're all sent. Nothing is sent twice. Anything else, such as charts, editing or new foods, needs a connection.

Signing out clears the copy. Changes that are still waiting stay on the phone and are sent when you next sign in, and openVitae asks first.

## Finding your way around

<img src="images/home.png" width="300" alt="The Home screen">

On a phone, the tabs along the bottom are:

- **Home:** today at a glance. Start your next workout, then see whether you're [ready to train](insights.md#ready-to-train) today, what's planned for today, your next race, today's supplements to tick off, your latest body numbers and your recent activities.

  The row of four buttons near the top logs the everyday things without leaving Home. Each opens a sheet from the bottom of the screen:

  - **Weigh-in:** your weight, and body fat if you measure it, with your last weigh-in beside it. For another day or another measurement, go to Body.
  - **Food:** the same search, barcode scan and quick entry as on Food, for the meal of the hour.
  - **Journal:** a note for today.
  - **Activity:** something you did today: tap one of your usual types, then fill in the duration, distance and effort. For the start time, heart rate, gear and the rest, follow **More details** to the full form. The sheet also starts or resumes a workout.

  Food and Journal leave the row when you turn those parts of the app off.
- **Activities:** everything you've done, and the **Plan**.
- **Workouts:** your strength templates and the exercise library.
- **Body:** weigh-ins and other measurements.
- **More:** everything else, such as Food, Goals, Races, the Coach, the weekly report, insights and Settings.

On a computer, the same places are in a sidebar on the left. Your account menu (your initials, top right) has Settings and signing out.

## Next steps

- Turn on [two-factor sign-in](settings-and-security.md#two-factor-sign-in). Home reminds you until you do, because your account holds health data.
- Bring in what you already have: [recordings from a watch](activities.md#recordings-from-a-watch-or-another-app), [Garmin Connect](activities.md#garmin-connect), or [an export or a spreadsheet](your-data.md).
- Set up your first [strength template](workouts.md#templates) or [log an activity](activities.md#logging-an-activity-by-hand).
