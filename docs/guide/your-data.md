# Your data

Everything in openVitae can leave it as ordinary files, and come back from them.

## Exporting

**Settings → Your data → Export** downloads a `.zip` with one CSV file per kind of record: activities, sets, measurements, foods, goals, techniques and so on. A README inside explains the columns. CSV files open in any spreadsheet app, so you can also use the export to look at your data elsewhere. Text that a spreadsheet app would take for a formula, such as a note starting with "-" or "=", has a ' in front so it shows as text; importing takes it off again.

Meal photos are left out unless you tick **Include meal photos**, since they make the `.zip` much larger. An export with them brings them back when it's imported.

The export holds everything except your password, two-factor secrets and access tokens, and the original recording files, which stay on the server.

## Importing

**Settings → Your data → Import…** takes:

- an openVitae export (the whole `.zip`, or one CSV file from it), to restore a backup or move to another server;
- a training spreadsheet (`.xlsx`), to bring in history you kept by hand. See below.

Nothing is saved straight away. A preview shows, file by file, what would be added and updated, and any problems with their file and line. **Import** applies it. Importing never deletes anything, and importing the same file twice changes nothing. If any row has a problem, nothing is imported until it's fixed.

### A training spreadsheet

A workbook is read sheet by sheet, each found by its name:

| Sheet | What it holds |
|---|---|
| Runs | Date, time in minutes, distance in km, heart rate, cadence, shoes, weather, altitude, climb, terrain, location and notes |
| Exercise | Date and what was done: a workout's name, "BJJ class" and so on |
| Body | Weight in kg and body fat % |
| Heart | Resting heart rate and HRV |
| Plan | Dated runs with a distance in km, whether they were done, and notes |
| Nutrition | Fuel products (gels, drinks) with carbohydrate, sodium, a rating and whether to buy them again |
| Notes | Free text: a line with your height ("Height 180 cm") and lines starting with "Goal" ("Goal: 22% body fat, 75 kg") |
| Journal | A date and an entry, kept in your [journal](activities.md#journal-and-symptoms) |

Columns are found by their headers, so their order doesn't matter, and columns openVitae works out itself (rolling averages, BMI, pace) are skipped. A sheet's table ends at its first column without a header, so a side table beside it, such as shoe mileage next to the runs, is left out. Other sheets are skipped, and the preview says which. Weights typed as formulas in pounds (`=160.5/2.2`) are converted exactly, and "NA" or "Not measured" become empty. The preview lists what was guessed, such as an activity's type from its name, so you can check before importing.

You can keep the spreadsheet going and import it again whenever you like: rows already in openVitae are left as they are, rows you corrected are updated, and new rows are added, even when you insert or sort rows. A row you delete from the spreadsheet stays in openVitae; delete it there too.

### From another app

<img src="images/measurements-import.png" width="300" alt="Importing weigh-ins from a scale app's CSV file: the columns and what each holds">

**Settings → Your data → From another app…** takes weigh-ins and other readings, or activities, from any app's CSV file or spreadsheet, such as a scale app's export or a running app's list of activities:

1. Choose the file. Commas, semicolons and tabs all work.
2. Check what openVitae guessed: whether the file holds **Measurements** or **Activities**, which column is the date (and the time, if it's separate), how dates are written (year, month or day first), and what each other column holds, in which unit. For measurements, that's kilograms or pounds, centimetres or inches, hours or minutes. For activities, it's the type, title, duration and moving time (written like 1:02:03, or in seconds, minutes or hours), distance (km, miles or metres), climb, heart rate, calories, cadence, effort and notes. Change anything that's wrong, or leave a column out.
3. For activities, check what each kind in the type column becomes: "Ride" a bike ride, "Weight Training" strength training, and so on. Anything unrecognised starts as Other.
4. **Check** shows how many it would add and lists any problems by line.
5. **Import** saves them.

Each reading is known by its measurement and time, and each activity by its row, so importing the same file, or a later export that overlaps it, adds only what's new. Two weigh-ins on one day are both kept. An activity whose row changed since you imported it (renamed in the other app, say) is updated rather than added again. An activity you have already, logged by hand or from a watch, is left out, and the check says how many were.

Imported activities complete planned workouts just as logged ones do.

### Recordings

Recordings from a watch (FIT, GPX, TCX) are imported on the Activities tab; see [Activities](activities.md#recordings-from-a-watch-or-another-app).

## Backups

The server makes a backup of the database every night and keeps the last two weeks (without the recordings' samples, which it rebuilds from their original files after a restore). Whoever runs the server should also copy its data folder somewhere safe, encrypted, because it holds health data; see [Deploying](../DEPLOYMENT.md#backups). An export now and then is a good backup of your own, too.
