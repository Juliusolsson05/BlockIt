import { DEFAULTS, HOLD_MS } from './settings.js';

// Chrome reads this popup from the folder each time, but keeps the page filter in
// memory until the extension is reloaded. Without this check the popup looks new
// while the pages still run the old filter.
const onDisk = await fetch('manifest.json', { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
if (onDisk && onDisk.version !== chrome.runtime.getManifest().version) chrome.runtime.reload();

const $ = (id) => document.getElementById(id);
let saved;

const SITES = ['rule', 'postRule'];
function openTab(name) {
  for (const site of SITES) {
    const open = site === name;
    $(`tab-${site}`).setAttribute('aria-selected', open);
    $(`tab-${site}`).tabIndex = open ? 0 : -1;
    $(`panel-${site}`).hidden = !open;
  }
}
for (const site of SITES) {
  $(`tab-${site}`).addEventListener('click', () => openTab(site));
  $(`tab-${site}`).addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const other = SITES.find((name) => name !== site);
    openTab(other); $(`tab-${other}`).focus();
  });
}

const FIELDS = ['rule', 'postRule', 'minMinutes', 'leaveSeconds', 'feedLimit', 'showRelated', 'hideExtras'];

function read(name) {
  const field = $(name);
  if (field.type === 'checkbox') return field.checked;
  return field.type === 'number' ? Number(field.value) : field.value.trim();
}

// Shows how the AI understood a rule, because a misread rule would hide the wrong things.
const line = (text) => Object.assign(document.createElement('div'), { textContent: text });
const latest = {};
async function explain(name) {
  const rule = read(name), box = $(`${name}-meaning`);
  if (latest[name] === rule) return;
  latest[name] = rule;
  if (!rule) return box.replaceChildren(line('Write what you want to see, or what should go.'));
  box.replaceChildren(line('Reading your rule…'));
  // Waits for a pause in the typing.
  await new Promise((r) => setTimeout(r, 600));
  let answer;
  while (latest[name] === rule) {
    answer = await chrome.runtime.sendMessage({ to: 'background', type: 'plan', rule });
    if (!answer?.loading) break;
    box.replaceChildren(line('The AI is starting…'));
    await new Promise((r) => setTimeout(r, 300));
  }
  if (latest[name] !== rule) return;
  if (!answer?.plan) return box.replaceChildren(line(answer?.error || 'The AI could not read this. Try other words.'));
  const { keep, want, remove } = answer.plan;
  box.replaceChildren(...[
    keep ? 'Keeps everything, except what it hides.' : `Only shows: ${want.join('; ')}`,
    remove.length && `Hides: ${remove.join('; ')}`,
    keep && want.length && `Always keeps: ${want.join('; ')}`,
  ].filter(Boolean).map(line));
}

function draw() {
  SITES.forEach(explain);
  const empty = SITES.find((name) => !read(name));
  const changed = FIELDS.some((name) => read(name) !== saved[name]);
  $('save').disabled = Boolean(empty) || !changed || !$('form').checkValidity();
  // The rule at fault can be on the tab you are not looking at.
  $('save').textContent = empty ? `Your ${$(`tab-${empty}`).textContent} rule is empty` : changed ? 'Save' : 'Saved';
}

async function refresh() {
  saved = await chrome.storage.local.get(DEFAULTS);
  $('state').textContent = saved.enabled ? 'Blocking' : 'Off';
  $('off').hidden = !saved.enabled;
  $('on').hidden = saved.enabled;
}

let hold;
function startHold() {
  if (hold) return;
  const port = chrome.runtime.connect({ name: 'hold-to-turn-off' });
  const started = performance.now();
  const tick = () => {
    const elapsed = performance.now() - started;
    $('off').querySelector('i').style.transform = `scaleX(${Math.min(1, elapsed / HOLD_MS)})`;
    $('off').querySelector('b').textContent = `Keep holding: ${Math.max(0, Math.ceil((HOLD_MS - elapsed) / 1000))}`;
    hold.frame = requestAnimationFrame(tick);
  };
  hold = { port };
  tick();
}
function stopHold() {
  if (!hold) return;
  hold.port.disconnect();
  cancelAnimationFrame(hold.frame);
  hold = null;
  $('off').querySelector('i').style.transform = 'scaleX(0)';
  $('off').querySelector('b').textContent = 'Hold 20 seconds to turn off';
}

$('off').addEventListener('pointerdown', (e) => { if (e.button === 0) { $('off').setPointerCapture(e.pointerId); startHold(); } });
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture', 'blur', 'keyup']) $('off').addEventListener(type, stopHold);
$('off').addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); startHold(); } });
$('off').addEventListener('contextmenu', (e) => e.preventDefault());
$('on').addEventListener('click', () => chrome.storage.local.set({ enabled: true }));
$('form').addEventListener('input', draw);
$('form').addEventListener('submit', (e) => {
  e.preventDefault();
  chrome.storage.local.set(Object.fromEntries(FIELDS.map((name) => [name, read(name)])));
});
chrome.storage.onChanged.addListener(() => { stopHold(); refresh().then(draw); });

// Chrome only tells the address of pages BlockIt works on.
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
openTab(tab?.url?.startsWith('https://x.com/') ? 'postRule' : 'rule');
await refresh();
for (const name of FIELDS) {
  if ($(name).type === 'checkbox') $(name).checked = saved[name];
  else $(name).value = saved[name];
}
draw();
