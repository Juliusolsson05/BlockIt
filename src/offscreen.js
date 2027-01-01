// The model lives in an offscreen document because Chrome shuts service workers
// down after 30 idle seconds, which would mean reloading the model all the time.
import * as ort from 'onnxruntime-web/jspi';
import { Tokenizer } from '@huggingface/tokenizers';
import { SIZES, pieces } from './model-files.js';
import { PLANNER, decide, question, readPlan } from './plan.js';

ort.env.wasm.wasmPaths = chrome.runtime.getURL('ort/');
ort.env.wasm.numThreads = 1;

let model, failure;
const ready = load().then((m) => { model = m; }, (e) => { failure = String(e?.message || e); console.error(e); });

const file = (name) => chrome.runtime.getURL(`models/${name}`);
async function bytes(name) {
  const all = new Uint8Array(SIZES[name]);
  await Promise.all(pieces(name).map(async ({ file: piece, from }) => {
    const reader = (await fetch(file(piece))).body.getReader();
    for (let at = from, part; !(part = await reader.read()).done; at += part.value.length) all.set(part.value, at);
  }));
  return all;
}

async function load() {
  if (!(await navigator.gpu?.requestAdapter())) throw new Error('WebGPU is not available in this Chrome.');
  const json = (name) => fetch(file(name)).then((r) => r.json());
  const settings = await json('tokenizer_config.json').catch(() => { throw new Error('The AI model is missing. Run: npm run model'); });
  const open = async (name, parts, options) => ort.InferenceSession.create(file(`${name}.onnx`), {
    executionProviders: ['webgpu'], logSeverityLevel: 3, externalData: await Promise.all(parts.map(async (part) => ({ path: part, data: await bytes(part) }))), ...options,
  });
  const tokenizer = new Tokenizer(await json('tokenizer.json'), settings);
  const words = await open('embed_tokens_q4f16', ['embed_tokens_q4f16.onnx_data']);
  // What the model remembers stays on the graphics card; only its answer is read back.
  const outputs = Object.fromEntries((await json('outputs.json')).map((name) => [name, name === 'logits' ? 'cpu' : 'gpu-buffer']));
  const decoder = await open('decoder_model_merged_q4f16', ['decoder_model_merged_q4f16.onnx_data', 'decoder_model_merged_q4f16.onnx_data_1'], { preferredOutputLocation: outputs });
  const id = (word) => tokenizer.encode(word, { add_special_tokens: false }).ids[0];
  return { tokenizer, words, decoder, yes: id('Yes'), no: id('No'), end: id('<|im_end|>') };
}

const integers = (list) => BigInt64Array.from(list, BigInt);
const number = (half) => {
  const exponent = (half >> 10) & 31, part = half & 1023, sign = half & 32768 ? -1 : 1;
  return exponent ? sign * (1 + part / 1024) * 2 ** (exponent - 15) : sign * part * 2 ** -24;
};

function nothingRead() {
  const state = {};
  for (const { name, shape } of model.decoder.inputMetadata) {
    if (!name.startsWith('past')) continue;
    const dims = shape.map((size) => (typeof size === 'number' ? size : size === 'batch_size' ? 1 : 0));
    state[name] = new ort.Tensor('float16', new (globalThis.Float16Array || Uint16Array)(dims.reduce((a, b) => a * b, 1)), dims);
  }
  return { state, length: 0 };
}
const forget = ({ state }) => Object.values(state).forEach((tensor) => tensor.dispose());

// Reads more text after what was already read, and returns what it expects next.
async function read(before, text) {
  const ids = Array.isArray(text) ? text : model.tokenizer.encode(text, { add_special_tokens: false }).ids;
  const length = before.length + ids.length;
  const { inputs_embeds = null, ...rest } = await model.words.run({ input_ids: new ort.Tensor('int64', integers(ids), [1, ids.length]) });
  const { logits, ...after } = await model.decoder.run({
    inputs_embeds: inputs_embeds || Object.values(rest)[0],
    attention_mask: new ort.Tensor('int64', new BigInt64Array(length).fill(1n), [1, length]),
    position_ids: new ort.Tensor('int64', integers([0, 1, 2].flatMap(() => ids.map((_, i) => before.length + i))), [3, 1, ids.length]),
    num_logits_to_keep: new ort.Tensor('int64', integers([1]), []),
    ...before.state,
  });
  const state = Object.fromEntries(Object.entries(after).map(([name, tensor]) => [name.replace(/^present(_conv|_recurrent)/, 'past$1').replace(/^present\./, 'past_key_values.'), tensor]));
  const value = logits.data instanceof Uint16Array ? (i) => number(logits.data[i]) : (i) => logits.data[i];
  return { state, length, value, size: logits.data.length };
}

const ask = (system) => `<|im_start|>system\n${system}<|im_end|>\n<|im_start|>user\n`;
// The empty "think" part makes it answer at once.
const ANSWER = '<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n';

async function write(system, user) {
  const written = [];
  let now = await read(nothingRead(), ask(system) + user + ANSWER);
  while (written.length < 300) {
    let best = 0;
    for (let i = 1; i < now.size; i++) if (now.value(i) > now.value(best)) best = i;
    if (best === model.end) break;
    written.push(best);
    const next = await read(now, [best]);
    forget(now);
    now = next;
  }
  forget(now);
  return model.tokenizer.decode(written);
}

const plans = new Map();
function planFor(rule) {
  if (!plans.has(rule)) {
    const plan = write(PLANNER, `Wish: ${rule}`).then(readPlan);
    plan.catch(() => plans.delete(rule));
    plans.set(rule, plan);
  }
  return plans.get(rule);
}

// The question is the same for every post, so it is read once and kept.
const asked = new Map();
async function fits(items, text) {
  if (!items.length) return -Infinity;
  const system = question(items);
  if (!asked.has(system)) {
    asked.set(system, await read(nothingRead(), `${ask(system)}Post: `));
    if (asked.size > 6) { const [oldest] = asked.keys(); forget(asked.get(oldest)); asked.delete(oldest); }
  }
  const answer = await read(asked.get(system), text + ANSWER);
  forget(answer);
  return answer.value(model.yes) - answer.value(model.no);
}

const known = new Map();
async function judge(rule, items) {
  const plan = await planFor(rule);
  const verdicts = [];
  for (const { id, text } of items) {
    const key = `${rule}\n${id}\n${text}`;
    if (!known.has(key)) {
      // A post that is only a picture cannot be judged, so it goes with the rest.
      if (!text) known.set(key, { ok: plan.keep, why: 'no text' });
      else {
        const want = await fits(plan.want, text.slice(0, 1500)), remove = await fits(plan.remove, text.slice(0, 1500));
        known.set(key, { ok: decide(plan, want, remove), why: `want ${want.toFixed(1)}, remove ${remove.toFixed(1)}` });
      }
    }
    verdicts.push({ id, ...known.get(key) });
  }
  return { verdicts };
}

const WORK = {
  judge: ({ rule, items }) => judge(rule, items),
  plan: async ({ rule }) => ({ plan: await planFor(rule) }),
};

// One thing on the graphics card at a time: a session cannot run two inputs at once.
let queue = ready;
chrome.runtime.onMessage.addListener((message, _sender, reply) => {
  if (message.to !== 'model') return;
  if (failure) return reply({ error: failure });
  if (!model) return reply({ loading: true });
  if (message.type === 'status') return reply({ ready: true });
  queue = queue.then(() => WORK[message.type](message)).then(reply, (e) => { console.error(e); reply({ error: String(e?.message || e) }); });
  return true;
});
