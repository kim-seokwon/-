// F — 재고: 실사 먼저 / 재발주 분리 · 브랜드 미지정  ·  H — 캘린더 선택일이 달을 따라감
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const src = fs.readFileSync(new URL('../main.js', import.meta.url), 'utf8');
const method = name => { const a = src.indexOf(`\n    ${name}(`); assert.ok(a > 0, name); return src.slice(a, src.indexOf('\n    }\n', a) + 6); };
const T = new Function('kstYMD', 'return class T {' + method('calMove') + '}')(() => '2026-12-07');

test('F: 마이너스는 재발주 목록에서 빼고 따로 세며, 미지정 분류가 있다', () => {
  assert.match(src, /const buy = reorder\.filter\(r => !INV\.isNeg\(r\.i\)\)/);
  assert.match(src, /실사 먼저 \$\{count\}품목/);
  assert.match(src, /invSelectedBrand === 'none'\) items = items\.filter\(i => !i\.brand_id\)/);
});

test('H: 달을 넘기면 선택일도 그 달로, 돌아오면 오늘', () => {
  const t = new T(); t.requestRender = () => {}; t.calDay = '2026-12-07'; t._calCursor = '2026-12-07';
  t.calMove(-1); assert.equal(t.calDay, '2026-11-01');
  t.calMove(1); assert.equal(t.calDay, '2026-12-07');
  t._calCursor = '2027-01-31'; t.calMove(1); assert.equal(t.calDay, '2027-02-01');
  t.calView = 'day'; t.calMove(1); assert.equal(t.calDay, '2027-02-02');
});
