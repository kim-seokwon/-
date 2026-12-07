// E — 생산 수량: 0 과 '미기록' 구분
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const src = fs.readFileSync(new URL('../main.js', import.meta.url), 'utf8');
const method = name => { const a = src.indexOf(`\n    ${name}(`); assert.ok(a > 0, name); const line = src.slice(a + 1, src.indexOf('\n', a + 1)); return line.endsWith('}') ? '\n' + line : src.slice(a, src.indexOf('\n    }\n', a) + 6); };
const T = new Function('return class T {' + ['_jobProg', '_qtyCell', '_vendorProg'].map(method).join('') + '}')();
const t = new T();

test('안 적은 값은 미기록, 적은 0 은 0', () => {
  const none = t._jobProg({ status: 'active' });
  assert.deepEqual([none.noQty, none.noDone, none.ordered, none.left], [true, true, 0, 0]);
  const zero = t._jobProg({ status: 'active', qty: 100, done_qty: 0 });
  assert.deepEqual([zero.noQty, zero.noDone, zero.done, zero.left], [false, false, 0, 100]);
  assert.equal(t._jobProg({ status: 'done', qty: 5 }).noDone, false);
  assert.match(t._qtyCell(0, true), /미기록/);
  assert.equal(t._qtyCell(0, false), '0');
});

test('생산처 합계는 미기록 건수를 센다', () => {
  const p = t._vendorProg({ jobs: [{ status: 'active' }, { status: 'active', qty: 10, done_qty: 3 }, { status: 'done', qty: 9 }] });
  assert.deepEqual([p.n, p.noQtyN, p.noDoneN, p.ordered, p.done, p.left], [2, 1, 1, 10, 3, 7]);
});
