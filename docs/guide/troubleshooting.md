# Common problems

## Signing in

**"Wrong setup code" when creating the account:** the code is in the server's log, written when it starts; a restart makes a new one, so use the latest. Spaces, dashes and capitals don't matter.

**"Incorrect username or password"**, then **"Too many failed attempts. Try again later."**: after a few wrong passwords, sign-in pauses for a while to stop guessing. Wait a few minutes and try again. If someone else is guessing, devices you've signed in on before keep working: only new ones wait. To sign in on a new phone meanwhile, whoever runs the server can make a link for it with `openvitae trust-device <username>` (see [Deploying](../DEPLOYMENT.md#maintenance-commands)); open it on the phone within 15 minutes, then sign in as usual. If you've forgotten your password, whoever runs the server can set a new one with a command; see [Deploying](../DEPLOYMENT.md#maintenance-commands).

**Lost the phone with your authenticator app:** choose **Use a recovery code instead** when asked for a code. Then, in Settings → Sign-in and security, turn two-factor sign-in off and on again with your new phone. If you've lost the recovery codes too, the server's owner can turn it off with a command.

**You keep landing back on the sign-in page:** use the `https://` address. The sign-in is only kept over a secure connection.

## The app

**It looks like an older version after an update:** the app updates itself in the background. Close it completely and open it again.

**"openVitae was updated" or "Something went wrong" on a screen:** tap **Reload**. A workout in progress is kept on your phone, so nothing is lost.

**After the server is updated,** the app switches to the new version by itself the next time you come back to it, or when you reload. A workout or anything else being logged is kept.

**A cloud with a number in the header:** changes made without a connection. They are sent by themselves once the server can be reached; you don't have to do anything. See [Without a connection](getting-started.md#without-a-connection).

**"No room left on this device":** the storage the browser gives openVitae is full, so a workout under way and changes made without a connection can't be kept on the phone. They're kept while the app stays open, so leave it open until they're saved. The app's offline copy of your data makes way first, so this is rare; freeing up space on the phone, or clearing other sites' data in the browser, makes room.

**"Not saved: the server refused these":** a change made without a connection that the server didn't accept, for example a value it considers implausible. Its reason is shown next to it; **Discard** it and enter it again.

**Times or "today" look wrong:** check the time zone in [Settings](settings-and-security.md#profile-and-units). It decides when your day starts.

## Notifications

**No "Turn on for this device" on an iPhone or iPad:** they come only to openVitae added to the Home Screen, with an up-to-date iOS. In Safari, tap Share, then Add to Home Screen; open it from there and turn them on in its Settings.

**"Notifications are blocked for openVitae":** they were refused once, so the browser doesn't ask again. Allow them in the browser's settings for the site (on a phone, its settings for the browser or the Home Screen app), then tap **Turn on for this device** again.

**They stopped coming to a device:** if it's gone from the list, they were turned off for the browser or app on that device, or it was removed; turn them on there again. If the server was restored without `data/secrets/vapid.pem`, turn them off and on again on each device. An Android phone without Google Play services can't get them; use ntfy there.

## Workouts and activities

**"Couldn't reach the server" when finishing a workout:** nothing is lost. The workout is kept on your phone; tap **Finish workout** again when you have a connection. It keeps the time you first finished.

**An imported recording says "Already imported":** you've imported it before, perhaps as another copy of the same file. openVitae recognises recordings by their contents, not their names.

**A recording joined the wrong activity:** open the activity and choose **Separate** next to the recording.

**An activity has no effort, so it doesn't count toward load:** open it, **Edit**, and set its effort.

**Garmin Connect stopped syncing:** Settings → Garmin Connect says why. If Garmin asked openVitae to slow down, it tries again later by itself. If the sign-in expired, sign in again. Files exported from Garmin Connect can always be imported meanwhile.

## Scanning and photos

**The camera doesn't open:** allow the camera for openVitae's address in your browser's settings (on an iPhone: Settings → Apps → Safari → Camera). The camera only works over `https://`.

**Scanning is slow the first time:** the barcode reader loads with the first scan; later scans are quicker. In poor light, or if a barcode won't read, type its digits and tap **Look up**.

**"Open Food Facts doesn't know that barcode":** fill in the food yourself, with the barcode. It's kept, so the next scan finds it.

**"Couldn't be reached"** for Open Food Facts or USDA FoodData Central: the server couldn't reach the service; try again later. Searches in USDA FoodData Central work without a key but with low limits; if they run out, whoever runs the server can add a free key of their own.

**Reading a label or a meal from a photo fails:** the coach's model has to accept images. Many local models don't; vision models such as Qwen2.5-VL or Llama 3.2 Vision do.

## The coach

**No answer, or it gives up after a while:** a model on a home computer can take a minute or more, especially the first time. Use **Test** in Settings to check the connection. If answers keep failing after about a minute, the server's reverse proxy may be giving up first; see [Deploying](../DEPLOYMENT.md#10-coach-optional).

## Food and measurements

**The energy balance has no estimate yet:** it needs food logged on 21 of the last 28 days and weigh-ins on 4 of them. The page says which is missing.

**An import lists problems:** nothing is imported until every listed line is fixed. Correct the file and choose it again; the lines and columns given are the file's own.
