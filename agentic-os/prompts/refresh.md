---
title: Refresh numbers
description: Pulls today's calendar and channel numbers onto the home screen.
---
Refresh my dashboard. Use only connectors I already have, only to read. Never guess a number: leave out anything you cannot read.

1. Calendar: events from today through the next 7 days.
2. Channels: followers and views over the last 28 days for each of my own social accounts, and the same follower number from the previous file if there is one.
3. Headlines: up to four items that matter for the projects in my vault's hot note.

Write the result to `{{LIVE_FILE}}` as JSON in exactly this shape:

{"events":[{"title":"","start":"2026-01-31T09:00:00+01:00","end":"","allDay":false}],
 "channels":[{"name":"","platform":"YouTube","followers":0,"previousFollowers":0,"views28d":0}],
 "headlines":[{"title":"","source":"","url":"https://"}]}

Then tell me in two sentences what you filled in and what you could not reach.
