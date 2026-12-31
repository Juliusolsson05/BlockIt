// Makes leaving a video a decision: any way out of the page starts a countdown,
// and the video keeps playing meanwhile. Closing the tab cannot be delayed,
// because Chrome gives no page that power.
let bar, timer, letThrough = false;

const onVideo = () => location.pathname === '/watch';
const currentId = () => new URLSearchParams(location.search).get('v');

// Someone who has seen the video to the end is done, not distracted.
function finished() {
  const video = document.querySelector('video.html5-main-video');
  return !video || video.ended || (video.duration > 0 && video.currentTime / video.duration > 0.97);
}

function leavesVideo(href) {
  const url = new URL(href, location.href);
  if (!/^https?:$/.test(url.protocol)) return false;
  // Chapters and timestamps link to the same video.
  return !(url.pathname === '/watch' && url.searchParams.get('v') === currentId());
}

function cancel() {
  clearInterval(timer);
  bar?.remove();
  bar = null;
}

function countDown(seconds, go) {
  if (bar) return; // clicking again must not restart or shorten the wait
  const from = location.href, until = Date.now() + seconds * 1000;
  bar = document.createElement('div');
  bar.id = 'blockit-leave';
  bar.setAttribute('role', 'alertdialog');
  const text = document.createElement('span');
  const stay = Object.assign(document.createElement('button'), { textContent: 'Keep watching' });
  stay.addEventListener('click', cancel);
  bar.append(text, stay);
  // In full screen only the player itself is visible.
  (document.fullscreenElement || document.body).append(bar);
  stay.focus({ preventScroll: true });
  const tick = () => {
    if (location.href !== from) return cancel();
    const left = Math.ceil((until - Date.now()) / 1000);
    text.textContent = `Leaving this video in ${left}`;
    if (left > 0) return;
    cancel();
    letThrough = true;
    go();
    setTimeout(() => { letThrough = false; }, 1500);
  };
  tick();
  timer = setInterval(tick, 200);
}

export function guardLeaving(getSettings) {
  const seconds = () => {
    const s = getSettings();
    return s?.enabled && onVideo() && !letThrough && !finished() ? s.leaveSeconds : 0;
  };
  const hold = (event, go) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    countDown(seconds(), go);
  };

  window.addEventListener('click', (event) => {
    // A new tab leaves this video where it is.
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey) return;
    const link = event.target.closest?.('a[href]');
    if (link && link.target !== '_blank' && leavesVideo(link.href) && seconds()) return hold(event, () => link.isConnected ? link.click() : location.assign(link.href));
    const next = event.target.closest?.('.ytp-next-button, .ytp-prev-button');
    if (next && seconds()) hold(event, () => next.click());
  }, true);

  const search = () => {
    const query = document.querySelector('input[name="search_query"], input#search')?.value.trim();
    if (query) location.assign(`/results?search_query=${encodeURIComponent(query)}`);
  };
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.target.matches?.('input[name="search_query"], input#search') && seconds()) hold(event, search);
    if (event.key === 'N' && event.shiftKey && !event.target.matches?.('input, textarea, [contenteditable]') && seconds()) hold(event, () => document.querySelector('.ytp-next-button')?.click());
  }, true);
  window.addEventListener('click', (event) => {
    if (event.target.closest?.('button[aria-label="Search"], #search-icon-legacy') && document.activeElement && seconds()) hold(event, search);
  }, true);

  // The back button. Chrome lets a page refuse it once per user gesture, so
  // pressing it twice in a row still gets out.
  window.navigation?.addEventListener('navigate', (event) => {
    if (event.navigationType !== 'traverse' || !event.cancelable || !seconds()) return;
    if (!leavesVideo(event.destination.url)) return;
    const steps = event.destination.index - navigation.currentEntry.index;
    event.preventDefault();
    countDown(seconds(), () => history.go(steps));
  });

  // Autoplay would leave the video for you, to something nobody chose.
  document.addEventListener('ended', (event) => {
    if (!getSettings()?.enabled || !onVideo() || !event.target.matches?.('video.html5-main-video')) return;
    let tries = 0;
    const stop = setInterval(() => {
      const button = document.querySelector('.ytp-autonav-endscreen-upnext-cancel-button');
      if (button?.offsetHeight) button.click();
      if (button?.offsetHeight || ++tries > 20) clearInterval(stop);
    }, 150);
  }, true);

  document.addEventListener('yt-navigate-finish', cancel);
}
