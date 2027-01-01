import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRule, splitQuality } from '../src/rule.js';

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
  assert.deepEqual(splitQuality(parseRule('Only interesting posts that share knowledge. No slop')), { quality: true, show: [], hide: [] });
  // A topic next to a quality word must survive it, and "does not" is not a topic.
  assert.deepEqual(splitQuality(parseRule('Only really good business insights no junk or stuff that does not teach me anything')), { quality: true, show: ['business'], hide: [] });
  assert.deepEqual(splitQuality(parseRule('only machine learning')), { quality: false, show: ['machine learning'], hide: [] });
  assert.deepEqual(splitQuality(parseRule('Only startups and economics, no politics')), { quality: false, show: ['startups', 'economics'], hide: ['politics'] });
});
