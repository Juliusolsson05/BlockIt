// The model lives in an offscreen document because Chrome shuts service workers
// down after 30 idle seconds, which would mean reloading the model all the time.
import * as ort from 'onnxruntime-web/jspi';
import { Tokenizer } from '@huggingface/tokenizers';
import { parseRule, expandRule, splitQuality } from './rule.js';
import quality from './quality.json';

ort.env.wasm.wasmPaths = chrome.runtime.getURL('ort/');
ort.env.wasm.numThreads = 1;

const IMAGE = 256, TOKENS = 77;
// Picked with `npm run bench` on real titles; see test/videos.json.
const CUTOFF = { show: 1.5, hide: 0, quality: 0 };
const THUMBNAIL_WEIGHT = 1;

let models, failure;
const ready = load().then((m) => { models = m; }, (e) => { failure = String(e?.message || e); console.error(e); });

async function load() {
  if (!(await navigator.gpu?.requestAdapter())) throw new Error('WebGPU is not available in this Chrome');
  const file = (name) => chrome.runtime.getURL(`models/${name}`);
  const json = (name) => fetch(file(name)).then((r) => r.json());
  const open = (name) => ort.InferenceSession.create(file(name), { executionProviders: ['webgpu'], logSeverityLevel: 3 });
  const tokenizer = new Tokenizer(await json('tokenizer.json'), await json('tokenizer_config.json'));
  return { tokenizer, text: await open('text.onnx'), thumbnail: await open('thumbnail.onnx') };
}

function rows(tensor) {
  const width = tensor.dims.at(-1);
  return Array.from({ length: tensor.dims[0] }, (_, i) => {
    const row = Float32Array.from(tensor.data.subarray(i * width, (i + 1) * width));
    const norm = Math.hypot(...row);
    return row.map((x) => x / norm);
  });
}

async function embedTexts(texts) {
  const ids = new BigInt64Array(texts.length * TOKENS);
  texts.forEach((text, i) => {
    let t = models.tokenizer.encode(text).ids;
    // The end token must survive truncation: the model reads its answer from there.
    if (t.length > TOKENS) t = [...t.slice(0, TOKENS - 1), t.at(-1)];
    t.forEach((id, j) => { ids[i * TOKENS + j] = BigInt(id); });
  });
  return rows((await models.text.run({ input_ids: new ort.Tensor('int64', ids, [texts.length, TOKENS]) })).text_embeds);
}

const canvas = new OffscreenCanvas(IMAGE, IMAGE);
const context = canvas.getContext('2d', { willReadFrequently: true });

async function thumbnailPixels(id) {
  try {
    const response = await fetch(`https://i.ytimg.com/vi/${id}/mqdefault.jpg`, { signal: AbortSignal.timeout(4000) });
    if (!response.ok) return null;
    // Squashed, not cropped: the words at the edges of a thumbnail matter.
    context.drawImage(await createImageBitmap(await response.blob()), 0, 0, IMAGE, IMAGE);
    const { data } = context.getImageData(0, 0, IMAGE, IMAGE);
    const size = IMAGE * IMAGE, out = new Float32Array(size * 3);
    for (let i = 0; i < size; i++) for (let c = 0; c < 3; c++) out[c * size + i] = data[i * 4 + c] / 255;
    return out;
  } catch { return null; }
}

async function embedThumbnails(ids) {
  const found = [];
  for (const [i, pixels] of (await Promise.all(ids.map(thumbnailPixels))).entries()) if (pixels) found.push([i, pixels]);
  const result = ids.map(() => null);
  if (!found.length) return result;
  const size = 3 * IMAGE * IMAGE, batch = new Float32Array(found.length * size);
  found.forEach(([, pixels], n) => batch.set(pixels, n * size));
  const out = rows((await models.thumbnail.run({ pixel_values: new ort.Tensor('float32', batch, [found.length, 3, IMAGE, IMAGE]) })).image_embeds);
  found.forEach(([i], n) => { result[i] = out[n]; });
  return result;
}

const rules = new Map();
function compileRule(kind, text) {
  const key = `${kind}\n${text}`;
  if (!rules.has(key)) rules.set(key, (async () => {
    const parsed = parseRule(text);
    const topics = kind === 'post' ? splitQuality(parsed) : parsed;
    const { show, hide, others } = expandRule(topics);
    const wanted = show.length > 0;
    // With something to show, hidden topics simply join the competition.
    const target = wanted ? show : hide, against = wanted ? [...others, ...hide] : others;
    const all = [...target, ...against];
    const split = (e) => ({ target: e.slice(0, target.length), against: e.slice(target.length) });
    return {
      wanted, empty: !target.length, quality: Boolean(topics.quality),
      text: split(await embedTexts(all.map((t) => `a ${kind} about ${t}`))),
      thumbnail: kind === 'video' && split(await embedTexts(all.map((t) => `a YouTube thumbnail about ${t}`))),
    };
  })());
  return rules.get(key);
}

function closeness(vector, { target, against }) {
  const total = (list) => {
    const s = list.map((v) => 100 * v.reduce((sum, x, i) => sum + x * vector[i], 0));
    const max = Math.max(...s);
    return max + Math.log(s.reduce((sum, x) => sum + Math.exp(x - max), 0));
  };
  return total(target) - total(against);
}

// How much a post teaches. Topic wording cannot measure this, so it is a small
// trained layer; see scripts/train_quality.py.
const knowledge = (vector) => quality.weights.reduce((sum, w, i) => sum + w * vector[i], quality.bias);

function verdict(rule, text, thumbnail) {
  if (rule.quality) {
    const score = knowledge(text);
    if (score <= CUTOFF.quality || rule.empty) return { score, ok: score > CUTOFF.quality };
  }
  if (rule.empty) return { score: 0, ok: true };
  const score = closeness(text, rule.text) + (thumbnail ? THUMBNAIL_WEIGHT * closeness(thumbnail, rule.thumbnail) : 0);
  return { score, ok: rule.wanted ? score > CUTOFF.show : score <= CUTOFF.hide };
}

const known = new Map();
async function judge(kind, ruleText, items) {
  const rule = await compileRule(kind, ruleText);
  const key = (item) => `${kind}\n${ruleText}\n${item.id}\n${item.text}`;
  const fresh = items.filter((item) => !known.has(key(item)));
  if (fresh.length) {
    const texts = await embedTexts(fresh.map((item) => item.text));
    const thumbnails = kind === 'video' ? await embedThumbnails(fresh.map((item) => item.id)) : [];
    fresh.forEach((item, i) => known.set(key(item), verdict(rule, texts[i], thumbnails[i])));
  }
  return items.map((item) => ({ id: item.id, ...known.get(key(item)) }));
}

// One batch on the GPU at a time: a session cannot run two inputs at once.
let queue = ready;
chrome.runtime.onMessage.addListener((message, _sender, reply) => {
  if (message.to !== 'model') return;
  if (failure) return reply({ error: failure });
  if (!models) return reply({ loading: true });
  if (message.type === 'status') return reply({ ready: true });
  queue = queue.then(() => judge(message.kind, message.rule, message.items)).then(
    (verdicts) => reply({ verdicts }),
    (e) => { console.error(e); reply({ error: String(e?.message || e) }); },
  );
  return true;
});
