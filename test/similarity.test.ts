import { test } from 'node:test';
import assert from 'node:assert/strict';
import { similarity, tooSimilar, echoes } from '../server/similarity.ts';

const a = 'Your phone battery dies faster in winter because cold slows the chemistry inside it. Keep it in an inner pocket.';
test('identical scripts score 1 and unrelated scripts near 0', () => {
  assert.equal(similarity(a, a), 1);
  assert.ok(similarity(a, 'Three medieval castles you can still sleep in tonight for less than a hotel room.') < 0.05);
});
test('a lightly reworded copy is caught and names its source', () => {
  const copy = a.replace('dies', 'drains').replace('inner pocket', 'inside pocket');
  assert.deepEqual(tooSimilar(copy, [{ id: 9, text: 'something else entirely here' }, { id: 4, text: a }])?.id, 4);
});
test('a fresh take on the same topic passes', () => {
  assert.equal(tooSimilar('Left your phone in the car overnight? Here is what freezing does to a battery, and how to warm it safely.', [{ id: 4, text: a }]), null);
});
test('empty text never matches', () => assert.equal(tooSimilar('', [{ id: 1, text: '' }]), null));

test('a line that restates an earlier one is an echo, new information is not', () => {
  const said = ['The lithium ions inside have simply stopped moving fast enough to transfer electrons.', 'The chemical traffic jam dissolves once it warms up.'];
  assert.deepEqual(echoes(['The lithium ions can no longer move fast enough to carry electrons.', 'Charging below freezing plates metal onto the anode.'], said), [0]);
  assert.deepEqual(echoes(['The chemical traffic jam dissolves as soon as it warms.', 'Akira Yoshino built the first safe version in Japan.', 'It warms up.'], said), [0], 'very short lines are left alone');
  assert.deepEqual(echoes(['Glass bottles start as sand and soda ash.', 'Every glass bottle starts as sand and ash.'], []), [1], 'repeats inside the same chapter count too');
});
