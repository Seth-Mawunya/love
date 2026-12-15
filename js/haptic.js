// Something you can feel. Android phones vibrate. iPhone has no vibration for web apps, but flipping an
// iPhone-style switch makes a little haptic tap (Safari 17.4 and later; some iOS versions block it, and it
// may only work right after a touch). We flip a hidden one. Nothing happens where neither works.
const canVibrate = typeof navigator !== 'undefined' && 'vibrate' in navigator;
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

let label = null;
function iosTap() {
  try {
    if (!label) {
      label = document.createElement('label');
      label.setAttribute('aria-hidden', 'true');
      label.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.setAttribute('switch', '');
      input.tabIndex = -1;
      label.appendChild(input);
      document.body.appendChild(label);
    }
    label.click();
  } catch { /* not supported */ }
}

// One tap. ms is how long Android vibrates.
export function tap(ms = 30) {
  if (canVibrate && !isIOS) {
    try { navigator.vibrate(ms); } catch { /* ignore */ }
  } else if (isIOS) iosTap();
}

// A heartbeat you can feel: two taps, "lub-dub".
export function beat() {
  if (canVibrate && !isIOS) {
    try { navigator.vibrate([70, 110, 50]); } catch { /* ignore */ }
    return;
  }
  if (!isIOS) return;
  iosTap();
  setTimeout(iosTap, 180);
}

// A longer buzz for a big moment.
export function buzz() {
  if (canVibrate && !isIOS) {
    try { navigator.vibrate([40, 60, 40, 60, 200]); } catch { /* ignore */ }
  } else if (isIOS) {
    [0, 90, 180, 270].forEach((t) => setTimeout(iosTap, t));
  }
}
