import test from 'node:test';
import assert from 'node:assert/strict';
import { keepsMost, parseRule, splitQuality } from '../src/rule.js';

// Getting show and hide the wrong way round would hide exactly what the user asked for.
for (const [rule, show, hide] of [
  ['I do not want any slop, I only want content relevant for business', ['business'], ['slop']],
  ['i do not want any slop i only want content relevant for business content', ['business'], ['slop']],
  ['No gaming, no sports and no celebrity gossip. Everything else is fine', [], ['gaming', 'sports', 'celebrity gossip']],
  ["Don't show me politics or pranks", [], ['politics', 'pranks']],
  ['only cooking and woodworking', ['cooking', 'woodworking'], []],
  ['machine learning, but no hype', ['machine learning'], ['hype']],
  ['please', [], []],
]) test(rule, () => assert.deepEqual(parseRule(rule), { show, hide }));

test('quality words are not mistaken for topics on X', () => {
  assert.deepEqual(splitQuality(parseRule('Only interesting posts that share knowledge. No slop')), { quality: true, avoid: ['bait', 'dopamine'], show: [], hide: [] });
  // A topic next to a quality word must survive it, and "does not" is not a topic.
  assert.deepEqual(splitQuality(parseRule('Only really good business insights no junk or stuff that does not teach me anything')), { quality: true, avoid: ['bait', 'dopamine'], show: ['business'], hide: [] });
  assert.deepEqual(splitQuality(parseRule('only machine learning')), { quality: false, avoid: [], show: ['machine learning'], hide: [] });
  assert.deepEqual(splitQuality(parseRule('Only startups and economics, no politics')), { quality: false, avoid: [], show: ['startups', 'economics'], hide: ['politics'] });
});

// Reading "most" as a topic once hid every post. Any of these must leave ordinary posts alone.
for (const [rule, avoid, hide = []] of [
  ['Keep most posts, but remove engagment bait, dopamine slop and negativity.', ['bait', 'dopamine', 'negative']],
  ['Keep almost everything, just hide rage bait and negative stuff', ['bait', 'negative']],
  ['Show everything except engagement bait and memes', ['bait', 'dopamine']],
  ['get rid of slop and negativity but leave everything else', ['bait', 'dopamine', 'negative']],
  ['Let normal posts through, filter out engagement farming and toxic stuff', ['bait', 'negative']],
  ['less negativity and less engagement bait please', ['bait', 'negative']],
  ['stop showing me rage bait', ['bait', 'negative']],
  ['Hide the bait. Keep the rest.', ['bait']],
  ['no politics, no negativity', ['negative'], ['politics']],
]) test(rule, () => {
  assert.ok(keepsMost(rule));
  assert.deepEqual(splitQuality(parseRule(rule)), { quality: false, avoid, show: [], hide });
});

test('asking only for something is still strict', () => {
  for (const rule of ['Only AI labs', 'Only interesting posts that share knowledge. No slop', 'only memes']) assert.ok(!keepsMost(rule), rule);
});
