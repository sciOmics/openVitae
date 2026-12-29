# Notifications

openVitae can send you a summary of each week and a few alerts, as notifications on your phone or computer, by email, or in a chat app. Set them up in **Settings → Connections → Notifications**.

## Choosing where they go

**Send through** offers three ways:

- **This app:** notifications from openVitae itself, like any app's, on each phone or computer where you turn them on. Choose **This app**, tap **Turn on for this device** and allow notifications when asked; do the same on each device you want them on. The list shows where they're on: **Turn off** stops them on the device you're using, and **Remove** on another (a lost phone, say). Signing out turns them off on that device.
  - On an **iPhone or iPad**, they come only to openVitae added to the Home Screen (in Safari: Share, then Add to Home Screen). Open it from the Home Screen and turn them on there.
  - On **Android**, browsers get them through Google's push service, so they need Google Play services on the phone. On a phone without them, use ntfy.
- **ntfy:** a simple notification service with an app for iPhone and Android. Install the ntfy app, subscribe to a topic with a long, hard-to-guess name, and paste the topic's full address into **ntfy topic** (for example `https://ntfy.sh/your-hard-to-guess-topic`). Anyone who knows a topic's name on the public ntfy.sh server can read it, so make it unguessable, or use your own ntfy server with an **Access token**.
- **Another service:** Telegram, Signal, email, Discord, Pushover and many more, through Apprise. Paste an **Apprise address** in the form that service's Apprise documentation gives, for example `tgram://bot-token/chat-id` for Telegram. Several addresses, separated by spaces, send to all of them.

**Send a test** checks that a message arrives.

## What you can get

- **Weekly summary:** on the first morning of the week (Monday, or Sunday if your weeks start then), last week against the four before. It's the [weekly report](insights.md#weekly-report) in a few lines.
- **Shoes due for retirement:** when gear passes the distance you planned to replace it at.
- **Weigh-in reminder:** when you haven't weighed in for a while (**After how many days**), once each time.
- **Training load jumps:** when your load over the last week passes 1.5 times your usual, and again only after it settles.

The coach's [weekly review](coach.md#weekly-review), if you've turned it on, comes the same way.

Save with **Save notifications**. With **This app** and nothing set up before, turning on a device is enough.

Messages go through the service you pick, so they leave your server: the weekly summary, for example, carries your week's numbers. If that matters to you, run your own ntfy server, or use **This app**: each message is encrypted for the device it goes to, so Apple's, Google's or Mozilla's push service passes it on without being able to read it. Notifications can also show on a locked phone; the phone's settings decide whether they do.
