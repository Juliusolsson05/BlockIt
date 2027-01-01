import { DEFAULTS, HOLD_MS } from './settings.js';
import { parseRule } from './rule.js';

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

// Shows how a rule was understood, because a misread rule would hide the wrong things.
function explain(name) {
  const { show, hide } = parseRule(read(name));
  const line = (text) => Object.assign(document.createElement('div'), { textContent: text });
  const understood = show.length + hide.length > 0;
  $(`${name}-meaning`).replaceChildren(...(understood
    ? [line(`Shows: ${show.join(', ') || 'everything else'}`), ...(hide.length ? [line(`Hides: ${hide.join(', ')}`)] : [])]
    : [line('Name at least one topic to show or hide.')]));
  return understood;
}

function draw() {
  const understood = SITES.map(explain).every(Boolean);
  const changed = FIELDS.some((name) => read(name) !== saved[name]);
  $('save').disabled = !understood || !changed || !$('form').checkValidity();
  // The rule at fault can be on the tab you are not looking at.
  const unclear = SITES.find((name) => !explain(name));
  $('save').textContent = unclear ? `Your ${$(`tab-${unclear}`).textContent} rule names no topic` : changed ? 'Save' : 'Saved';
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
