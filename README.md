# Sweet Nest 💞

A tiny web app just for two: live chat, love buzzes, "Where are you?" location on tap, and games to play together.

- **No database and no accounts.** The two phones connect straight to each other (WebRTC through [PeerJS](https://peerjs.com)). Chat history is saved on each phone.
- **Hosted free on GitHub Pages.** It's just static files.
- **Installs like an app.** Open the link and tap *Add to Home Screen*.

## How to start

1. One of you opens the site and taps **Create our nest**. You get a secret code like `ABCD-2345`.
2. Tap **Send the invite** and send it to your love.
3. They open the link, add Sweet Nest to their Home Screen, open it, and **join with the code**.
4. When both apps are open, the pill at the top says **Together now**.

## What's inside

| | |
|---|---|
| 💬 Chat | Live messages, typing indicator, photos, voice notes, and double-tap to ❤️ a message. Messages wait on your phone until you're both in the app, then they send. |
| 💗 Buzzes | Thinking of you, kiss, hug, miss you: floating hearts and a vibration (Android). |
| 📍 Where are you? | Tap to ask. Location sharing starts on for new nests, so their phone answers by itself and shows them a note that you looked. Each person can turn it off in **Us**, and then their phone asks them first. Shows both pins, the distance and "Open in Maps". |
| 🎮 Games | Memory Match, Rock Paper Scissors, Tic-Tac-Toe, Connect Four, Draw Together, How Well Do You Know Me?, Would You Rather, Truth or Dare. |
| 🏠 Home | Days together and a countdown to your next special day, a 🔥 streak of days you were both in the app, moods, a question of the day, and “Hold the heart together”: when you both hold it, your phones glow and vibrate like a heartbeat. |
| 🎨 Colours | Pink, Lavender, Ocean, Sunset or Mint, each with a dark mode. |
| 🔔 Notifications | With the free [ntfy](https://ntfy.sh) app, you get a notification for messages, buzzes, game moves and location requests while Sweet Nest is closed. Set it up in the **Us** tab. |
| 🪺 My nests | One phone can hold several nests, each with its own code, partner, chat and games. Add, open or leave them in the **Us** tab. Only the open nest is connected. |
| ⚙️ Us | Either of you can edit both names and emojis. Location, notification and sound settings. |

## Good to know

- Both apps need to be **open at the same time** to talk live. Phones close a web app's connection when it's in the background, so a notification (through ntfy) is what tells your partner to open it. Then it reconnects in a few seconds and waiting messages arrive.
- Phones pause web apps in the background, so **location only works while the app is open** on that phone. Your partner sees your last shared spot and how long ago it was shared.
- On iPhone, the Home Screen app keeps its own storage, separate from Safari. That's why joining uses a code: open the app from the Home Screen, then join.
- New phone? Join again with the same code and pick who you were.

## Files

```
index.html            app page
css/theme.css         all colours, spacing and type (change the look here)
css/app.css           layout and components
js/app.js             pairing, home, settings, router
js/link.js            the phone-to-phone connection
js/chat.js            chat and buzzes
js/where.js           location
js/push.js            notifications through ntfy.sh
js/games/*.js         games
js/version.js         app version (stamped by bump.ps1)
js/update.js          checks for new versions and updates the app
sw.js                 offline cache
bump.ps1              run before every push so phones update themselves
morning/              a one-page good-morning surprise (see morning/README.md)
```

## Updating the app

1. Change the files.
2. Run `./bump.ps1` (stamps a new version).
3. Commit and push. GitHub Pages is live about a minute later.

Each phone checks for a new version whenever the app opens or comes back on screen, and every 5 minutes while open. If nobody is in the middle of something, it updates by itself. During a game, while typing, or while answering a question, it shows a **✨ New version — tap to update** button instead.

Test two people on one computer by opening `?profile=one` and `?profile=two` in two tabs.
