import test from 'node:test';
import assert from 'node:assert/strict';
import { decide, readPlan } from '../src/plan.js';

test('a plan that would empty the feed is put right', () => {
  assert.deepEqual(readPlan('{"others":"remove","want":[],"remove":["posts about sports"]}'), { keep: true, want: [], remove: ['posts about sports'] });
  assert.deepEqual(readPlan('Sure: {"others": "remove", "want": ["jokes"], "remove": ["anything that is not funny"]}'), { keep: false, want: ['jokes'], remove: [] });
  assert.throws(() => readPlan('I cannot do that'));
});

test('what was asked for beats what should go, unless only some posts are wanted', () => {
  const YES = 3, NO = -3;
  const unless = { keep: true, want: ['tax'], remove: ['politics'] };
  assert.equal(decide(unless, YES, YES), true);
  assert.equal(decide(unless, NO, YES), false);
  assert.equal(decide(unless, NO, NO), true);
  const only = { keep: false, want: ['business'], remove: ['begging for likes'] };
  assert.equal(decide(only, YES, NO), true);
  assert.equal(decide(only, 1, YES), false);
  assert.equal(decide(only, YES, -0.5), true);
  assert.equal(decide(only, NO, NO), false);
  assert.equal(decide({ keep: true, want: [], remove: ['food'] }, -Infinity, NO), true);
});
