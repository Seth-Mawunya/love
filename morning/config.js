/*
  ✏️  EDIT THIS FILE. Everything she sees comes from here.

  In any line:  {name} becomes her name,  {me} becomes yours,
                {time} becomes the time she opens the link.

  Test any part quickly by adding ?scene=... to the link:
  gate, news, loading, wrapped, quiz, game, titles, letter, countdown, reveal
*/
window.MORNING = {
  herName: "@Ms.Dorcy",
  yourName: "Chef",
  pageTitle: "🛵 Order for {name}",

  // 🎵 The song you made for her: plays softly from her first tap, all through the show
  song: { src: "music/song.mp3", title: "Miss Dorcy (A.K.A. Lovie)", artist: "by your Chef 👨🏾‍🍳", start: 0 },
  songVolume: 0.4, // 0–1: how loud it plays under the sound effects

  // 💍 The love song for the big reveal, played from YouTube.
  //    To change it: open the song on YouTube, copy the code after "watch?v=" and put it first in the list.
  //    The others are backups in case a video can't be played on other websites.
  //    start = the second to start from (e.g. 0, or 32 to jump straight to the chorus)
  finalSong: {
    youtube: ["u2ah9tWTkmk", "byxFUKxhT3s"],
    title: "Ordinary",
    artist: "Alex Warren",
    start: 0,
  },

  // 📸 Photos in the order they drop in at the end
  photos: [
    { src: "photos/01-her.jpg", caption: "where it all started 😍" },
    { src: "photos/02-skirt.jpg", caption: "the skirt is given." },
    { src: "photos/04-cutie.jpg", caption: "my talkative, loud-laugh, cutie self 🤭" },
    { src: "photos/03-young-elder.jpg", caption: "the young elder 🥱" },
    { src: "photos/05-braids.jpg", caption: "the first time you braided" },
    { src: "photos/06-cap.jpg", caption: "Lovie 💛" },
    { src: "photos/11-office.jpg", caption: "office wear, finally 😂" },
    { src: "photos/08-yellow.jpg", caption: "superwoman" },
    { src: "photos/09-light.jpg", caption: "take me to this light 📸" },
    { src: "photos/07-beans.jpg", caption: "beans is ready. am I invited? 👨🏾‍🍳" },
    { src: "photos/10-shades.jpg", caption: "busy body 😎" },
    { src: "photos/12-sunkiss.jpg", caption: "mmmm, sun kiss ☀️" },
    { src: "photos/13-diamond.jpg", caption: "shine bright like a diamond 💎" },
  ],

  // 1. The delivery
  gateEyebrow: "Chef's Kitchen · Tarkwa",
  gateTitle: "Your order has arrived.",
  order: [
    "1× Good Morning (extra large)",
    "1× Chef, fully awake this time",
    "Extra love, extra jollof",
    "NO pepper 🌶️🚫",
  ],
  gateButton: "Collect my order 🛵",

  // 2. Breaking news
  news: [
    "Good morning. This is GH Love News, live from Chef's kitchen.",
    "At exactly {time}, {name} opened her eyes. Sleeping Beauty is officially awake. 😴➡️😍",
    "Sources confirm the Chef has lost his steeze. She says: “But you have.” 😂",
    "The pepper he ground last night has been arrested for being too hot. 🌶️🚔",
    "And finally: a man in Tarkwa misses her. Paaa. 🥹",
  ],
  lateLine: "(Yes, it's {time}. Sleeping Beauty wakes up when she likes. 👑)",
  ticker: [
    "customer is awake",
    "chef on high alert",
    "jollof prices stable",
    "13,359 messages and counting",
    "eeeiii",
    "kor 🤣",
    "waakye don cast again",
  ],
  newsButton: "Eeeiii 😳 what is this?",

  // 3. Loading screen (it breaks on purpose)
  loading: [
    "Grinding pepper (small this time) 🌶️",
    "Warming the jollof 🍛",
    "Counting your 😂 in our chat…",
    "Loading Chef's steeze… (not found)",
  ],
  errorLine: "ERROR: Customer too beautiful. Chef cannot cope.",
  retryLine: "Retrying with extra jollof… 🍛💗",
  doneLine: "Order ready. ✨",

  // 4. "Our Chat, Wrapped"
  wrappedTitle: "Our Chat, Wrapped 🎁",
  wrapped: [
    { n: 13359, label: "messages since 6 August", joke: "Starting with my legendary opener: “Hello. How is you ?” 😂" },
    { n: 930, label: "times you sent 😂", joke: "Me? Only 643. So who is the funny one? 😌" },
    { n: 1079, label: "voice notes from you", joke: "Certified Voice Note Queen 🎙️👑 (I sent 786)" },
    { n: 313, label: "times you called me “baby”", joke: "I counted. Every single one. 🥹" },
    { since: "2026-08-21T02:23:00", label: "days since I first said “I love you”", joke: "Day 2. 2:23 AM. Still not moving too fast. ❤️" },
  ],
  wrappedButton: "Okay, now test me 😏",

  // 5. "How well do you know US?" — mark the right answer with  correct: true
  quizTitle: "How well do you know us?",
  quiz: [
    {
      q: "What was Chef's very first message to you?",
      answers: [
        { label: "Hey beautiful 😍" },
        { label: "Hello. How is you ? 😂", correct: true },
        { label: "Good morning, queen" },
        { label: "Can I buy you jollof?" },
      ],
      right: "Correct 😂 Grammar was on leave that day.",
      wrong: "Eeeiii 😂 It was “Hello. How is you ?” Smooth, I know.",
    },
    {
      q: "How did I become your Chef?",
      answers: [
        { label: "I cooked banku for you" },
        { label: "I sell food in Tarkwa" },
        { label: "I wasted my mom's rice cooking jollof 🍛", correct: true },
        { label: "I watched one YouTube video" },
      ],
      right: "Yes! And you wanted to BUY jollof. My first customer. 😂",
      wrong: "Kor 🤣 I was wasting my mom's rice on jollof, and you wanted to buy some.",
    },
    {
      q: "When did I first say “I love you”?",
      answers: [
        { label: "Day 2, at 2:23 AM 🙈", correct: true },
        { label: "After one month" },
        { label: "On a video call" },
        { label: "You said it first" },
      ],
      right: "Day 2. 2:23 AM. “Maybe I'm moving too fast…” I wasn't. ❤️",
      wrong: "Day 2, at 2:23 AM! “Maybe I'm moving too fast…” 🙈",
    },
    {
      q: "My African wear makes me look like a…",
      answers: [
        { label: "King 👑" },
        { label: "Pastor 🙏" },
        { label: "Groom 🤵🏾" },
        { label: "Young elder 🥱", correct: true },
      ],
      right: "Your words, not mine. 😂 The young elder is still offended.",
      wrong: "A YOUNG ELDER 🥱. You said it on 21 August. I haven't forgotten. 😂",
    },
    {
      q: "Chef's weirdest fantasy?",
      answers: [
        { label: "Winning a dance battle 💃🏾" },
        { label: "Kissing in the rain… then thunder strikes ⛈️", correct: true },
        { label: "Cooking for 100 people" },
        { label: "Flying to Dubai ✈️" },
      ],
      right: "Then we run inside and continue. 😂💔",
      wrong: "Kissing in the rain… then thunder strikes and we run inside. ⛈️😂",
    },
    {
      q: "Last night, what did Chef lose because of the pepper?",
      answers: [
        { label: "His phone 📱" },
        { label: "His appetite" },
        { label: "His steeze 😎", correct: true },
        { label: "His keys 🔑" },
      ],
      right: "And you said “But you have.” 😂 I'm still recovering.",
      wrong: "His STEEZE 😎. And you said “But you have.” 😂",
    },
    {
      q: "Final question. Do you love your Chef?",
      answers: [
        { label: "YES ❤️", reply: "I knew it. 😌 I love you too, Lovie.", burst: ["❤️", "💖", "💘", "🍛"] },
        {
          label: "No",
          runaway: true,
          // what the No button says each time it escapes
          dodges: ["Are you sure? 🤨", "Think again", "Wrong button", "Nope 🙅🏾‍♀️", "Can't catch me 😜", "Not today", "Try the other one", "Still no??"],
          // what Chef says under the question each time she tries
          pleads: [
            "Ehn?? 🤨 Customer, read the question again.",
            "Chef is crying in the kitchen 😭🍛",
            "You said “I love you too baby”. I have receipts 📸",
            "The button is shy. It doesn't want to be pressed 🙈",
            "Eeeiii! After all the jollof?? 😩",
            "Sleeping beauty, wake up and press YES 😴",
            "Even the pepper loves me more than this button 🌶️",
            "Okay now you're just playing with me 😂",
          ],
          giveUpAfter: 8,
          surrender: "Okay fine… YES ❤️",
          surrenderLine: "See? Even the No button loves me 😌",
        },
      ],
    },
  ],
  scorePerfect: "{score}/{total}! Certified Customer of the Year 🏆",
  scoreOkay: "{score}/{total}. Not bad, Customer 😌 Chef forgives you.",

  // 6. Mini game
  gameTitle: "Chef's Kitchen Rush 🍛",
  gameIntro: "Tap the jollof 🍛 and hearts ❤️ before they fall. Avoid the pepper 🌶️. You know what it did to Chef.",
  gameSeconds: 15,
  gameButton: "Start cooking 🔥",
  gameEnd: "You served {score} plates! Chef is proud. 👨🏾‍🍳",
  gameZero: "0 plates?? 😂 Eeeiii Customer. Chef will cook for you anyway.",
  gameNext: "Next 👉",

  // 7. Royal decree
  titlesEyebrow: "By order of the Chef 👨🏾‍🍳",
  titlesHeading: "{name} is hereby awarded the following titles:",
  titles: [
    "Most Beautiful Soul",
    "Keeper of My Heart",
    "Queen of Sweetness 🍯",
    "Professional Smile Maker 😊",
    "Voice Note Queen 🎙️",
    "Sleeping Beauty 😴",
    "Superwoman 💪🏾",
    "Busy Body 😂",
    "One-of-One Woman",
    "My Favourite Person ❤️",
  ],
  titlesStamp: "APPROVED ✅",
  titlesButton: "Wait, there's more 👀",

  // 📼 Our tapes: short clips (no sound; your song plays underneath). Max 10s each.
  tapesEyebrow: "Exhibit A: the evidence 📼",
  tapesTitle: "Now showing: US 🎬",
  tapes: [
    { src: "videos/01-first-night.mp4", caption: "21 Aug, 2:00 AM · the night it all started 🥹" },
    { src: "videos/02-that-smile.mp4", caption: "24 Aug · that smile. That one. 😍" },
    { src: "videos/03-braid-flip.mp4", caption: "3 Sep · the braid flip 💁🏾‍♀️" },
    { src: "videos/04-vibe.mp4", caption: "3 Sep · outside looking like a whole vibe ✨" },
    { src: "videos/05-blushing.mp4", caption: "3 Sep · blushing at me again 🙈" },
    { src: "videos/06-spa-day.mp4", caption: "26 Sep · spa day, Customer edition 🥒😂" },
    { src: "videos/07-today.mp4", caption: "3 Oct · “Today” 🤍" },
    { src: "videos/08-dance-break.mp4", caption: "7 Nov · DANCE BREAK 💃🏾" },
    { src: "videos/09-blue-light.mp4", caption: "15 Nov · blue-light baddie 💙" },
    { src: "videos/10-face-filter.mp4", caption: "23 Nov · face-filter queen 🤪" },
    { src: "videos/11-chef-ironed.mp4", caption: "25 Nov · Chef, freshly ironed 👨🏾‍🍳" },
    { src: "videos/12-chef-on-the-move.mp4", caption: "28 Nov · Chef on the move ✌🏾" },
    { src: "videos/13-your-chef.mp4", caption: "…and your Chef 😎" },
    { src: "videos/14-bonnet-call.mp4", caption: "Bonnet o’clock video call 😂" },
    { src: "videos/15-our-call.mp4", caption: "Our video call. Look at that smile. 📞❤️" },
    { src: "videos/16-last-night.mp4", caption: "Last night, 3:28 AM 🧢🥹" },
  ],
  tapesEnd: "That’s a wrap. Starring: you. 🎬❤️",
  tapesButton: "Play the voice notes 🎙️",

  // 🎙️ Voice notes I kept. who: "her" or "me"
  voiceEyebrow: "From the archives 🎙️",
  voiceTitle: "Voice notes I never deleted",
  voiceHint: "Tap ▶ to play",
  voiceNotes: [
    { src: "voice/4-we-love-you.m4a", who: "her", date: "28 Aug", caption: "“Okay, we love you.” · week three 💌" },
    { src: "voice/2-singing.m4a", who: "her", date: "6 Sep, 1:39 AM", caption: "Customer sings 🎤 (I still replay this)" },
    { src: "voice/3-blush.m4a", who: "her", date: "13 Sep, 2:49 AM", caption: "The one that made me blush 🙈" },
    { src: "voice/6-sleep-early.m4a", who: "her", date: "16 Sep, 8:19 AM", caption: "Customer scolding Chef for not sleeping early 😂" },
    { src: "voice/5-your-name.m4a", who: "me", date: "8 Oct", caption: "Me, explaining why I love your name 👨🏾‍🍳" },
    { src: "voice/1-love-you-so-much.m4a", who: "her", date: "27 Sep, 2:54 AM", caption: "“I love you so, so, so, so much.” ❤️" },
  ],
  voiceButton: "Okay I'm emotional now 🥹",

  // 8. The letter
  letterTo: "Dear Nye Afɛnɔ,",
  letter: [
    "It started with a customer who wanted to buy jollof. 😂 Somehow she ended up with the whole chef.",
    "I said “I love you” on day 2, at 2:23 AM. Maybe it was fast. 13,000 messages later, I'm still sure.",
    "Lately life got busy and we didn't get much time. I told you your absence was becoming annoying 😌 because I really missed you.",
    "Then last night happened. Pepper, tomato purée, my lost steeze, your laugh, and a call that went past 3 AM. It felt like us again.",
    "You once asked what I missed: your talkative self, your loud laugh, or your cutie self. The answer is all three. Every day.",
    "So good morning, my Afɛnɔ. Your chef woke up with you on his mind. Again.",
  ],
  letterFrom: "— Your Chef 👨🏾‍🍳❤️",
  letterButton: "There's one more thing… 👀",

  // 9. Countdown, then 10. the big reveal with the photos and the song
  countdownLine: "Headphones on, Lovie. Ready?",
  revealEyebrow: "Today's forecast: 100% chance of you",
  revealLine: "“Every morning, I still choose you.” 🎶",
  closing: "Here's a toast 🥂 to you, to me, and to this beautiful madness. Now go and send me your smile. 😌",

  // Little beeps and booms during the show (the song is separate)
  soundEffects: true,
};
