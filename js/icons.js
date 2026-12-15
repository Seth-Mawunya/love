// Small line icons, drawn in the current text colour (like the ones on an iPhone).
const svg = (body, extra = '') =>
  `<svg class="icon" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${body}</svg>`;

export const ICONS = {
  chat: svg('<path d="M12 3.5c-5.2 0-9.5 3.4-9.5 7.7 0 2.4 1.3 4.5 3.4 5.9l-.9 3.6 4.1-2c.9.2 1.9.3 2.9.3 5.2 0 9.5-3.4 9.5-7.8S17.2 3.5 12 3.5z"/>'),
  heart: svg('<path d="M12 20s-7.6-4.5-9.3-9.1C1.5 7.6 3.5 4.5 6.8 4.5c2.2 0 3.9 1.2 5.2 3 1.3-1.8 3-3 5.2-3 3.3 0 5.3 3.1 4.1 6.4C19.6 15.5 12 20 12 20z"/>'),
  games: svg('<path d="M7.2 7.5h9.6a5 5 0 0 1 4.9 5.9l-.7 3.4a2.4 2.4 0 0 1-4.2 1.1L15 16H9l-1.8 1.9A2.4 2.4 0 0 1 3 16.8l-.7-3.4a5 5 0 0 1 4.9-5.9z"/><path d="M7.5 10.5v3.5M5.75 12.25h3.5"/><circle cx="15.8" cy="11" r="1" fill="currentColor" stroke="none"/><circle cx="17.9" cy="13.4" r="1" fill="currentColor" stroke="none"/>'),
  letter: svg('<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="m3.8 7 8.2 6.2L20.2 7"/>'),
  gear: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 13.5a7.6 7.6 0 0 0 0-3l2-1.6-2-3.4-2.4.9a7.6 7.6 0 0 0-2.6-1.5L14 2.5h-4l-.4 2.4A7.6 7.6 0 0 0 7 6.4l-2.4-.9-2 3.4 2 1.6a7.6 7.6 0 0 0 0 3l-2 1.6 2 3.4 2.4-.9a7.6 7.6 0 0 0 2.6 1.5l.4 2.4h4l.4-2.4a7.6 7.6 0 0 0 2.6-1.5l2.4.9 2-3.4z"/>'),
  phone: svg('<path d="M6.6 3.5h2.6l1.5 4-2 1.5a11.5 11.5 0 0 0 6.3 6.3l1.5-2 4 1.5v2.6a2.2 2.2 0 0 1-2.4 2.2C10.4 19 5 13.6 4.4 5.9a2.2 2.2 0 0 1 2.2-2.4z"/>'),
  pin: svg('<path d="M12 21s-6.5-5.8-6.5-11a6.5 6.5 0 0 1 13 0c0 5.2-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>'),
  plus: svg('<path d="M12 5.5v13M5.5 12h13"/>', 'stroke-width="2.2"'),
  up: svg('<path d="M12 19V5.5M6.5 11 12 5.5l5.5 5.5"/>', 'stroke-width="2.6"'),
  mic: svg('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>'),
  camera: svg('<path d="M4 7.5h3l1.5-2.5h7L17 7.5h3a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8.5a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.4"/>'),
  back: svg('<path d="M15 4.5 7.5 12l7.5 7.5"/>', 'stroke-width="2.4"'),
  music: svg('<path d="M9 18.5V5.8l11-2.3v12.7"/><circle cx="6.5" cy="18.5" r="2.5"/><circle cx="17.5" cy="16.2" r="2.5"/>'),
  chevron: svg('<path d="m9 5.5 6.5 6.5L9 18.5"/>', 'stroke-width="2.4"'),
};
