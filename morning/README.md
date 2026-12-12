# Good morning, @Ms.Dorcy ☀️

A good-morning show from her Chef 👨🏾‍🍳, built from our real chat. She opens one link and gets:

1. 🛵 **Her order arrives** from Chef's Kitchen, Tarkwa: "1× Good Morning (extra large) … NO pepper 🌶️🚫". (Her tap starts your song "Miss Dorcy", which plays softly through the whole show.)
2. 🚨 **GH Love News:** a LIVE banner, a news ticker, and headlines like "Chef has lost his steeze. She says: 'But you have.' 😂"
3. ⏳ **Loading her morning:** it crashes with "ERROR: Customer too beautiful. Chef cannot cope." The screen glitches, then it retries with extra jollof.
4. 🎁 **Our Chat, Wrapped:** 13,359 messages, her 930 😂s, 1,079 voice notes, 313 "baby"s, and a live count of days since "I love you" (day 2, 2:23 AM).
5. ❓ **How well do you know us?** Six questions about real moments, with a score at the end. Then "Do you love your Chef?", where the **No** button runs away.
6. 🍛 **Chef's Kitchen Rush:** a 15-second game. Tap the jollof and hearts and avoid the pepper.
7. 📜 **Royal decree:** her titles (Professional Smile Maker, Voice Note Queen, Busy Body 😂…), stamped APPROVED.
8. 📼 **Now showing: US:** a camcorder montage of 16 short clips (10 seconds at most, no sound), from the 21 August "first night" video to last night, including the best smiles from two video calls.
9. 🎙️ **Voice notes I never deleted:** six of your voice notes as WhatsApp-style bubbles she taps to play.
10. 📝 **The letter**, "Dear Nye Afɛnɔ", typed out line by line.
11. 3️⃣ **Countdown**, then
12. 🌅 **The reveal:** a flash, sunrise and confetti. "Ordinary" by Alex Warren starts playing and 13 photos drop in like polaroids.

## Change anything

All the words, photos and the song are in `config.js`.

**Music:** your song (`music/song.mp3`) plays from her first tap until the countdown. At the reveal it hands over to the love song in `finalSong`, which plays from YouTube in a small player at the bottom. To change that song, put another YouTube video code (the part after `watch?v=`) first in `finalSong.youtube`. If YouTube can't play (no internet, or the video can't be played on other websites), your song comes back up instead. Some iPhones won't let YouTube start on its own; then the player glows and says "Tap ▶ to play our song".

## Try it yourself first

Open the link with the sound on. To jump to one part, add `?scene=` to the link:
`gate`, `news`, `loading`, `wrapped`, `quiz`, `game`, `titles`, `tapes`, `voice`, `letter`, `countdown`, `reveal`.

## Send it

Commit and push. About a minute later it's live at:

**https://seth-mawunya.github.io/love/morning/**

> GitHub Pages sites are public. Anyone with the link can see the photos.
> `chat-export/` is kept out of Git, so the chat itself never goes online.
