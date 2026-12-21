import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageText, findPage, normalize, placeText, addressToIndex, indexToAddress, LEN } from '../src/babel.js';

test('an address and its index convert both ways', () => {
  const a = { hex: 987654321n, wall: 3, shelf: 4, volume: 31, page: 409 };
  assert.deepEqual(indexToAddress(addressToIndex(a)), a);
});

test('every page has 3200 symbols from the alphabet', () => {
  const text = pageText({ hex: 1n, wall: 0, shelf: 0, volume: 0, page: 0 });
  assert.equal(text.length, LEN);
  assert.match(text, /^[a-z ,.]+$/);
});

test('neighbouring pages look nothing alike', () => {
  const a = pageText({ hex: 5n, wall: 1, shelf: 2, volume: 3, page: 10 });
  const b = pageText({ hex: 5n, wall: 1, shelf: 2, volume: 3, page: 11 });
  let same = 0;
  for (let i = 0; i < LEN; i++) if (a[i] === b[i]) same++;
  assert.ok(same < LEN / 10, `${same} symbols in common`);
});

test('a page found by its text is that same page', () => {
  const address = { hex: 123456789n, wall: 2, shelf: 3, volume: 17, page: 200 };
  assert.deepEqual(findPage(pageText(address)), address);
});

test('any phrase can be found, among noise or alone', () => {
  const phrase = normalize('Hello, world! I was here.');
  assert.equal(phrase, 'hello, world. i was here.');
  for (const mode of ['noise', 'blank']) {
    const { page, pos } = placeText(phrase, mode);
    const text = pageText(findPage(page));
    assert.equal(text, page);
    assert.equal(text.slice(pos, pos + phrase.length), phrase);
  }
});

test('normalize removes accents and unsupported symbols', () => {
  assert.equal(normalize('¿Quién soy? Ñandú: 42'), 'quien soy. nandu, ');
});
