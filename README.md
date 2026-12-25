# Sweet Nest 💞

A tiny web app just for two: live chat, love buzzes, "Where are you?" location on tap, and games to play together.

- **No accounts.** When you're both in the app, the two phones talk straight to each other (WebRTC through [PeerJS](https://peerjs.com)). When you're not, a tiny private mailbox server (`server/`, a free Cloudflare Worker) holds everything until the other phone opens the app. It's locked with your nest code first, so the server can't read any of it. Chat history is saved on each phone.
- **Hosted free on GitHub Pages.** It's just static files.
- **Installs like an app.** Open the link and tap *Add to Home Screen*.

## How to start

1. One of you opens the site, types your name (and, if you like, a name for your nest) and taps **Create our nest**. You get a secret code like `ABCD-2345`.
2. Tap **Send the invite** and send it to your love.
3. They open the link, add Sweet Nest to their Home Screen, open it, type their own name and **join with the code**. The invite already says who it's from and the nest's name.
4. When both apps are open, the pill at the top says **Together now**.

## What's inside

| | |
|---|---|
| 💬 Chat | Opens first, and looks and feels like iMessage: bubbles in love pink, typing dots, Sent/Delivered/Read, big emoji, tap a message to see its time, double-tap to ❤️ it. **Swipe a message right to reply** (the answer shows a quote you can tap to jump back), or **hold it** for Reply, Love, Copy and Unsend. Unsend takes it off both phones, leaving “… unsent a message”. The **+** button holds photos, kisses, hugs, games and location; 📍 and 📞 sit at the top. Voice notes from the 🎤 in the message box. Everything arrives even when the other app is closed: it waits in your mailbox for up to 30 days. |
| 💗 Buzzes | Thinking of you, kiss, hug, miss you: floating hearts and a vibration (Android). |
| 📍 Where are you? | Tap to ask. Location sharing starts on for new nests, so their phone answers by itself and shows them a note that you looked. Each person can turn it off in **Settings**, and then their phone asks them first. Shows both pins, the distance and "Open in Maps". **In the chat:** + → 📍 Location sends where you are and asks where they are, as a card like the game cards: a little map with both of you, which way your love is from you (arrow and compass direction), how far, and how long by car (from OpenStreetMap's route planner, spots rounded to about 100 m). Only the newest card shows and it always shows where you both are now; tap it for the full map. |
| 🎵 Listen together | Tap **Music** on the Us page (or **+ → Listen together** in the chat), search for any song and tap it: it plays on both phones at the same moment. A mini player sits above the tabs, so the music keeps going while you chat, play games or move around. Either of you can pause, play or stop it for both, and picking a new song changes it for both. **Up next**: tap **＋** next to a search result to line songs up; either of you can add or remove (✕) songs, and the list is the same on both phones. When a song ends the next one starts on both, and ⏭ in the mini player skips to it. Tap the song name in the mini player to see Now playing and Up next. Your love gets a note to tap **Listen**; if their phone needs it (often iPhone), the video grows so they can tap ▶ once. YouTube sometimes plays an ad first: tap **Skip** and the song jumps to where the other phone is. Music comes from YouTube; it stops if you close Sweet Nest or lock the phone, because phones pause web apps' videos in the background. |
| 📺 Watch together | Any YouTube video on both phones at the same moment: **+ → 📺 Watch together** in the chat, or tap 📺 on the mini player while something plays. The video sits at the top, under the header, with the chat below. **Watch and chat:** when you start typing, the video floats as a small window in the corner (the header and tabs step aside) and the app fits above the keyboard, so the newest messages and the typing box stay in view; drag the little video to any corner, tap it to make it big again, or float it any time with ⧉. ⛶ makes it full screen (turn the phone sideways for a bigger picture): new messages show over the video for a few seconds and you can reply right there. ▾ makes it small again just on your phone. Pause, play, Up next and ⏭ work the same as Listen together. **Ads:** the player uses YouTube's privacy-enhanced mode (fewer personalised ads), and when one phone gets an ad or slow internet the other pauses at the same spot ("⏳ Waiting for …") and you both carry on together when it's over. |
| 🎮 Games | Played like iMessage games: in Connect Four, Tic-Tac-Toe, Rock Paper Scissors and Would You Rather your move waits until you tap **Send ↑** (tap somewhere else to change it). Every move posts a game card in the chat with a mini board and whose turn it is; only the newest card per game shows, and tapping it opens the game. Sounds for moves, sending, your turn, wins and losses (switch them off in Settings). **Love points 💗**: win a round +10, tie +3 each; giving up a round half-way costs 5 and hands the win to the other person. Whoever loses gets a sweet or silly **forfeit** (tap "I did it ✓" once done). Cards show a big 🏆 when you win and a red ✕ when you lose. Draw & Guess, Two Truths & a Lie, Word Duel (Wordle for two), Truth or Dare (Sweet, Flirty, Deep, and a 🔞 Naughty level that unlocks only when you **both** switch it on), Plan Our Visit, Memory Match, Rock Paper Scissors, Tic-Tac-Toe, Connect Four, Draw Together, How Well Do You Know Me?, Would You Rather. Turn games also work apart: make your move and your love plays theirs later. Tap 📞 at the top of any game (or of the chat) for a voice call that keeps going while you switch screens. If you leave the app, the call goes on hold and reconnects by itself when you're both back (up to 3 minutes); on iPhone your love hears you again once you return, because iPhone pauses web apps' microphones in the background, or use the little chat under the game. The list shows whose move it is. While you play, the tabs step aside for the board, your side glows when it's your turn, and a small chat stays at the bottom. A pick stays secret until you send it, you can both pick at the same moment, and what you've typed is kept if the other phone moves. **Same Brain** and **Who’s More Likely?** give you both the same five cards to answer in secret, then compare. **Emoji Riddle**: say a film, song, food or memory in emojis only. **Love Dice**: roll what to do for each other, apart or together. **Dots & Boxes**: close a box and go again. |
| 💞 Us | Laid out like a contact card: the two of you on top with your status, then round **Message**, **Call**, **Location** and **Play** buttons. Below that: days together and a countdown to your next special day, a 🔥 streak of days you were both in the app, moods, a question of the day, and “Hold the heart together”: when you both hold it, your phones glow and you hear and feel a “lub-dub” heartbeat every second, with a sparkle and buzz the moment your hearts meet. Android vibrates; iPhone gets haptic taps where iOS allows it (Safari 17.4+, not every version), and the heartbeat sound always. |
| 🎨 Colours | Pink, Lavender, Ocean, Sunset or Mint, each with a dark mode. |
| 🔔 Notifications | Built in: tap **Turn on notifications** (on the **Us** tab or in **Settings**) to get notified of messages, buzzes, game moves and location requests while Sweet Nest is closed. On iPhone it works from the Home Screen app (iOS 16.4+). Phones that can't do it can use the free [ntfy](https://ntfy.sh) app instead. |
| 🪺 My nests | One phone can hold several nests, each with its own code, partner, chat and games. Add, open or leave them in **Settings**. Only the open nest is connected. |
| ☁️ Backup | Settings → Backup. A few minutes after anything changes (at most every 10 minutes, and at least once a day), the whole nest (chat, photos, voice notes, letters, bucket list, points, games, moods, special days) is locked with your nest code on the phone and kept on Sweet Nest's server, so the server only holds scrambled data. On a new phone, join with the same code and the same seat: it offers to bring everything back. Your love's backup works too if yours is missing. Restoring adds to the phone and never deletes. A phone that hasn't restored never covers a bigger backup with its own. |
| ✅ Tasks | Get things done and earn love points. On the **Us** page (or **+ → 📝 Give a task** in the chat): write a task for yourself or for your love, pick its size (Quick +5, Medium +10, Big +20), and make it once (with a date if you like) or every day. Your next three show on the Us page to tick off right there; a ring shows how much of today is done. A task you give arrives as a card in the chat (and a notification when their app is closed) and the card turns to ✅ when it's done. Only the person it's for can tick it off, only the person who wrote it can change or remove it, and you both see both lists. Unticking takes the points back; the points join the same total as the games. |
| ⏰ Send later | In the chat, **+ → ⏰ Send later**: write a message now and pick when it arrives. It waits on Sweet Nest's server, locked with your code, so it goes out on time even if your phone is off. A strip above the typing box shows what's waiting: tap it to change, send now or delete. |
| ⭐ Best of us | Hold a message, photo or voice note and tap **Keep in Best of us**. It stays there for both of you after the chat has moved on. Unsending a message takes it out. |
| 🎁 Wishlist | A wishlist each, which you both see. **Plan it** quietly copies one of their wishes to your 🤫 Secret list, which stays on your phone only: never sent, not even in the backup. |
| ✈️ Next visit | Pick the day you see each other next and count down together, with a shared packing list. |
| 🌙 Sleep together | Tap good night when you go to sleep. When you both do on the same night, it counts as a night together, and in the morning Sweet Nest asks if you're up. |
| 📞 Calls | Every call and missed call, and how long you've talked in total. |
| 🏅 Badges | 25 milestones you earn together, with your progress toward the next ones. |
| ✨ Look and feel | A soft aurora glow drifts behind every screen; bars, sheets and the floating tab bar are frosted glass; cards, tiles and avatars have depth (glossy 3D avatars and heart, lifted glass cards that tip in 3D when pressed); buttons, bubbles, titles and numbers use rich gradients. Screens slide like a native app, cards arrive one after another, new messages and pop-ups spring in. All in one small stylesheet (css/fx.css, about 5 KB) that follows the colour theme and light/dark mode. Slower phones automatically get a lighter version (no blur, still background), and phones set to reduce motion or transparency are respected. The map library now loads only when Location opens, so the app starts lighter than before. |
| ⚙️ Settings | Laid out like the iPhone's own Settings: your name and picture on top, then grouped rows (tap one to edit it in a sheet with Cancel / Save) and green switches. Pick your own names and emojis, add a **profile photo** (📷 Add a photo, then drag it inside the circle and slide to zoom; saved as a small ~10–20 KB round picture that shows on the Us card, the chat header, Settings and the map on both phones; Remove photo goes back to the emoji), and name your nest (shown on the Us page and in My nests). Either of you can change any of them; each change syncs on its own, so renaming at the same time never undoes the other. Special days, notifications, location, sounds and colour. Under Privacy: **App lock** (a 4-digit code when the app opens, and after a minute away; 5 wrong tries wait 30 seconds; “Forgot code?” turns the lock off after an hour), with an optional **Photo after 3 wrong codes**: the front camera takes a picture of whoever is trying and sends it to your love in the chat, and you get a note when you unlock. The camera is asked for when you turn it on, never on the lock screen; if it isn't allowed, only the warning goes and **Read receipts** (turn them off and neither of you sees “Read”). |
| 🧭 Finding your way | Five tabs at the bottom like any phone app. Sections on Us, Love and Settings have the same small grey headings, with the tip or explanation underneath. Screens opened from another one (a game, Location) have the iPhone's ‹ back button at the top left and the title in the middle. |

## Good to know

- You **don't** need to be in the app at the same time. Messages, photos, voice notes, game moves and moods wait in the mailbox, and a notification tells your love to open Sweet Nest. Live extras (typing dots, drawing together, holding the heart) need you both in the app.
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
js/push.js            notifications (built in, with ntfy as a fallback)
js/mailbox.js         locked mailbox for when you're apart
js/voice.js           voice calls (straight between the phones) and the call bar
js/server.js          the mailbox server's address
server/               the mailbox server (Cloudflare Worker + Durable Object)
js/games/*.js         games
js/version.js         app version (stamped by bump.ps1)
js/update.js          checks for new versions and updates the app
sw.js                 offline cache
bump.ps1              run before every push so phones update themselves
morning/              a one-page good-morning surprise (see morning/README.md)
```

## The mailbox server

`server/` is a small Cloudflare Worker on the free plan. One Durable Object per nest keeps waiting messages, photos and voice notes for up to 30 days, plus each phone's notification address. Deploy changes with:

```
cd server
npm install
npx wrangler deploy
```

The notification signing key is a Worker secret (`npx wrangler secret put VAPID_PRIVATE_JWK`). Its public half is in `server/wrangler.toml` and `js/server.js`. To test locally, put the key in `server/.dev.vars`, run `npx wrangler dev --port 8787`, and open the app on `localhost`.

## Updating the app

1. Change the files.
2. Run `./bump.ps1` (stamps a new version).
3. Commit and push. GitHub Pages is live about a minute later.

Each phone checks for a new version whenever the app opens or comes back on screen, and every 5 minutes while open. If nobody is in the middle of something, it updates by itself. During a game, while typing, or while answering a question, it shows a **✨ New version — tap to update** button instead.

Test two people on one computer by opening `?profile=one` and `?profile=two` in two tabs.
