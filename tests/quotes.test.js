const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  createShufflePicker,
  pickContextMeme,
  getInteractQuote
} = require('../src/main/quotes');

test('createShufflePicker never repeats consecutively and covers every item per round', () => {
  const items = ['A', 'B', 'C', 'D'];
  const picker = createShufflePicker(items);

  let prev = null;
  for (let round = 0; round < 10; round++) {
    const seen = new Set();
    for (let i = 0; i < items.length; i++) {
      const cur = picker.next();
      assert.notEqual(cur, prev, `consecutive duplicate at round ${round}, step ${i}`);
      seen.add(cur);
      prev = cur;
    }
    assert.equal(seen.size, items.length);
  }
});

test('pickContextMeme only returns existing meme assets and avoids consecutive duplicates', () => {
  const memesDir = path.join(__dirname, '../assets/memes');
  const existing = new Set(fs.readdirSync(memesDir));
  const scenarios = [
    ['complete', 14],
    ['overdue', 14],
    ['urgent_1h', 14],
    ['normal', 14],
    ['interact', 14],
    ['idle', 2]
  ];

  let prev = null;
  for (let i = 0; i < 40; i++) {
    const [kind, hour] = scenarios[i % scenarios.length];
    const meme = pickContextMeme(kind, hour);
    assert.ok(existing.has(meme), `missing meme asset: ${meme}`);
    assert.notEqual(meme, prev, `consecutive duplicate meme: ${meme}`);
    prev = meme;
  }
});

test('getInteractQuote avoids consecutive duplicate quotes', () => {
  let prev = null;
  for (let i = 0; i < 30; i++) {
    const q = getInteractQuote();
    assert.notEqual(q, prev);
    prev = q;
  }
});
