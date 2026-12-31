import { DEFAULTS, HOLD_MS } from './settings.js';
import { parseRule } from './rule.js';

const $ = (id) => document.getElementById(id);
let saved;

function draw() {
  const { show, hide } = parseRule($('rule').value);
  const understood = show.length + hide.length > 0;
  const line = (label, list) => Object.assign(document.createElement('div'), { textContent: `${label}: ${list.join(', ')}` });
  $('meaning').replaceChildren(...(understood
    ? [line('Shows', show.length ? show : ['everything else']), ...(hide.length ? [line('Hides', hide)] : [])]
    : [Object.assign(document.createElement('div'), { textContent: 'Name at least one topic to show or hide.' })]));
  const changed = $('rule').value.trim() !== saved.rule || Number($('minutes').value) !== saved.minMinutes;
  $('save').disabled = !understood || !changed || !$('minutes').validity.valid || $('minutes').value === '';
}

async function refresh() {
  saved = await chrome.storage.local.get(DEFAULTS);
  $('state').textContent = saved.enabled ? 'Filter is on' : 'Filter is off';
  $('off').hidden = !saved.enabled;
  $('on').hidden = saved.enabled;
  draw();
}

let hold;
function startHold() {
  if (hold) return;
  const port = chrome.runtime.connect({ name: 'hold-to-turn-off' });
  const started = performance.now();
  const tick = () => {
    const elapsed = performance.now() - started;
    $('off').firstElementChild.style.transform = `scaleX(${Math.min(1, elapsed / HOLD_MS)})`;
    $('off').lastElementChild.textContent = `Keep holding: ${Math.max(0, Math.ceil((HOLD_MS - elapsed) / 1000))}`;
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
  $('off').firstElementChild.style.transform = 'scaleX(0)';
  $('off').lastElementChild.textContent = 'Hold 20 seconds to turn off';
}

$('off').addEventListener('pointerdown', (e) => { if (e.button === 0) { $('off').setPointerCapture(e.pointerId); startHold(); } });
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture', 'blur', 'keyup']) $('off').addEventListener(type, stopHold);
$('off').addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); startHold(); } });
$('off').addEventListener('contextmenu', (e) => e.preventDefault());
$('on').addEventListener('click', () => chrome.storage.local.set({ enabled: true }));
$('form').addEventListener('input', draw);
$('form').addEventListener('submit', (e) => {
  e.preventDefault();
  chrome.storage.local.set({ rule: $('rule').value.trim(), minMinutes: Number($('minutes').value) });
});
chrome.storage.onChanged.addListener(() => { stopHold(); refresh(); });

await refresh();
$('rule').value = saved.rule;
$('minutes').value = saved.minMinutes;
draw();
