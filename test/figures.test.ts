import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unsupported } from '../server/figures.ts';

const facts = 'Discharge works from -20 to 60 degrees. In 2019 three people shared the prize. It weighs 1,500,000 tonnes and lost 35% of its heat, about 2.5 kg.';
test('figures that are in the facts pass, however they are written', () => {
  for (const line of ['It works down to minus twenty degrees.', 'The 2019 prize.', 'That is 1.5 million tonnes.', 'One and a half million tonnes.', 'It lost thirty-five percent of its heat.', 'About 2.5 kilograms.']) assert.deepEqual(unsupported(line, facts), [], line);
});
test('invented figures are caught, in digits or in words', () => {
  assert.deepEqual(unsupported('About seventy percent of people think so.', facts), ['seventy percent']);
  assert.deepEqual(unsupported('Nine out of ten people get this wrong.', facts), ['nine out of ten']);
  assert.deepEqual(unsupported('It failed at 47 degrees in 1987.', facts), ['47', '1987']); assert.deepEqual(unsupported('Two hundred years ago.', facts), ['two hundred']);
  assert.deepEqual(unsupported('It is 10 times stronger.', facts), ['10 times']); assert.deepEqual(unsupported('It costs 5%.', ''), ['5%']); assert.deepEqual(unsupported('One in five phones.', ''), ['one in five']);
});
test('small everyday counts are not treated as claims', () => {
  for (const line of ['There are two reasons.', 'One thing happens first.', 'Wait for it.', 'No one knows.', 'Three seconds later, it was over.', 'Step 3 is the odd one.', 'Someone often tends to a tent.', 'One in the freezer, one on the desk.']) assert.deepEqual(unsupported(line, ''), [], line);
});
