# Settings and security

**Settings** is under More, and in the account menu (your initials, top right). It's a short list of sections; each opens a page of its own, with **‹ Settings** at the top to go back. Sections for parts of the app you've turned off (Garmin Connect, the coach) aren't listed, and **People** is only for the owner.

<img src="images/settings.png" width="300" alt="Settings: a list of sections, from Profile and units to About">

## Profile and units

- **Name**, **height** (for BMI), **birth date** and **maximum heart rate**. Heart-rate zones use your maximum heart rate, or estimate it from your age (208 − 0.7 × age) when it's empty.
- **Time zone:** where "today" is, for daily records and weekly totals. Activities keep the time zone they happened in.
- **Units:** kilometres or miles, kilograms or pounds (separately for body weight and for lifting), Celsius or Fahrenheit, and whether weeks start on Monday or Sunday. openVitae stores everything in metric units and shows it in yours, so switching later changes nothing that's saved.
- **Look up the weather for activities with a route:** see [Weather](activities.md#weather).

## Appearance

- **Light or dark:** light, dark, or **System** to follow the device (the default). It's kept per device, so a phone can be dark while a desk screen stays light. The account menu (your initials, top right) has the same switch.
- **Theme:** four looks. **Vitae** (calm teal, the default), **Ember** (coral and charcoal), **Midnight** (indigo, with true black in the dark for an OLED phone at night) and **Chalk** (monochrome with one lime colour). The theme follows you to every device you sign in on.
- **A colour per discipline:** running is blue, strength orange (amber under Ember), martial arts magenta, mobility violet and other cardio cyan. The colour shows in activity lists, on an activity's page and in plans. Turn it off to have everything in the theme's colour.

## Workouts

How workouts go, unless you change it for an exercise:

- **How hard each set was:** reps left (the default), RPE, easy/moderate/hard, or none. With reps left, holds and carries are rated easy, moderate or hard.
- **Rest after a set:** the rest timer's length, from 30 seconds to 5 minutes, or **Off**.
- **Suggest the next workout:** templates in the same rotation group take turns, and the one done least recently is marked **Up next** and offered on Home. Off until you turn it on.

Each exercise has the same two choices when you edit it (Workouts → Exercise library), with **My setting** following these.

## Screens

Turn off the parts of openVitae you don't use: the plan, running insights, races, martial arts, gear, fuel, food, supplements, the journal, goals, the coach and Garmin Connect. A part that's off:

- leaves the sidebar, More and Home, and the cards it adds elsewhere (fuel on a run, best efforts, techniques covered in a class, the coach's photo buttons);
- stops its background work: Garmin Connect isn't synced, the coach writes no weekly review, gear sends no retirement alerts, and the weekly summary leaves out the plan or ongoing symptoms;
- is left out of what the coach and assistant tokens can see, for food and the journal;
- keeps its data. It still counts where it feeds other numbers, it's still in exports, and turning it on again brings it all back.

A link to a screen that's off still opens it, with **Show it again**. **More → Show or hide screens** comes straight here.

Below the screens, **Measurements** has a box for each measurement, your own included. Untick what you don't track, such as waist or stress: it leaves Body, Home, Charts and Goals and isn't offered for logging, while its readings are kept. (This doesn't change what Garmin Connect brings in; that's chosen in [its own card](activities.md#garmin-connect).)

A new account starts small: running insights, food and goals are on, with body weight and the readings a watch brings in. The other screens, body fat and waist start off, ready to turn on here. Accounts from before keep everything as it was.

## Your own activity types and measurements

When the built-in ones don't cover something:

- **An activity type**, such as rock climbing: its name, its kind (cardio, strength, martial arts and so on, which decides where it counts), and whether it has a distance (to show distance and pace when logging it).
- **A measurement**, such as ferritin or grip strength: its name and unit, a group, how many decimals, which way is better (it colours changes), and the lowest and highest readings that make sense (anything outside is treated as a typo). The range can't be narrowed past readings you already have: change those first.

Either can be archived later. What you logged keeps it.

## Notifications

The weekly summary and a few alerts, on your phone or computer, by email or in a chat app: see [Notifications](notifications.md).

## Garmin Connect

See [Activities](activities.md#garmin-connect).

## Coach

See [The coach](coach.md#setting-it-up).

## Sign-in and security

### Two-factor sign-in

Your account holds health data, so turn on two-factor sign-in, especially if openVitae can be reached from the internet. With it on, signing in needs your password and a six-digit code from an authenticator app on your phone (such as Aegis, 2FAS, Google Authenticator or 1Password).

1. **Set up**, then enter your password.
2. Scan the QR code with the authenticator app, and enter the code it shows.
3. Save the **recovery codes** somewhere safe, away from your phone. Each one works once, instead of a code from the app.

If you lose your phone, sign in with a recovery code, then turn two-factor sign-in off and on again with your new phone. If you've lost the codes too, whoever runs the server can turn it off with a command; see [Deploying](../DEPLOYMENT.md#maintenance-commands). You can make a new set of recovery codes at any time; the old ones stop working.

### Password

**Change password** needs your current one. Choose at least 12 characters. A few unrelated words work well and are easy to type on a phone. Changing it signs out your other devices and, unless you clear **Also revoke access tokens**, revokes your [access tokens](#access-tokens): whoever had the old password could have made one. Scripts and shortcuts then need new ones.

### Access tokens

Access tokens let scripts, phone shortcuts and assistants use openVitae without your password:

- **What it's for:** a name, such as "Weigh-in shortcut".
- **It can:** **Read only** fetches your data but can't change it; **Read and write** can also log things; **Assistant** is for an assistant over MCP (see [Assistants over MCP](coach.md#assistants-over-mcp)): it only reaches the assistant tools, and only for the kinds of data you tick under **What it may look at**.
- **Expires:** after a time you choose, or never.

The token is shown once: copy it then. Revoke it here when you no longer need it. Tokens can't change your password, two-factor sign-in or other tokens; those always need you, signed in. For examples, such as logging a weigh-in from an iPhone shortcut, see [Deploying](../DEPLOYMENT.md#7-scripts-and-phone-shortcuts-optional), and for assistants, see [MCP](coach.md#assistants-over-mcp).

### Signing out

The account menu (your initials, top right) has **Sign out**. You're also signed out after 30 days without using openVitae, and after 90 days in any case.

## People

Only the server's owner (the account made at setup) has this section. Everyone on the server has their own data, settings, sign-in and two-factor sign-in; you see who they are and when they were last here, not what they log.

<img src="images/people.png" width="300" alt="People: the owner and one other person, and an invite waiting to be used">

- **Invite someone** makes a link for one person, good for a few days. Send it however you like. They open it, choose a username and password, and they're in, with a fresh start of their own (the welcome steps, the starter exercises). Links not yet used are listed, and **Withdraw** cancels one.
- **Password reset link**, in a person's **⋯** menu, is for someone who forgot their password. It lets them choose a new one; their old one works until then, and afterwards they're signed out everywhere and their access tokens stop working. If they've also lost their authenticator, tick **Turn off two-step sign-in too**.
- **Turn account off** signs them out everywhere and stops their tokens, notifications, Garmin syncing and coach reviews, without deleting anything. **Turn account on** undoes it.
- **Delete account…** removes the account and everything in it, files included. It asks for your password, and can't be undone (backups made before still hold a copy until they're replaced). To keep their data, ask them to export it first under **Your data**.
- **Allow home network addresses.** The coach and notifications send requests to addresses people type in. Anyone but you is limited to public addresses, so the server can't be used to reach other machines on your network. Allow it for people you trust who want, say, the model running on your NAS. Apprise notifications need it too.

Forgotten your own password? Whoever runs the server can reset it with a command; see [Deploying](../DEPLOYMENT.md#maintenance-commands).

## Your data

Export everything, import an export or a spreadsheet, and bring in readings or activities from another app: see [Your data](your-data.md).

## About

**About**, the last section, shows which version of openVitae the server runs, its licence (the GNU Affero General Public License: openVitae is free software), a link to its source code, and the disclaimer and terms of use you agreed to.
