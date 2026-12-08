// D — 상품 상세: 생산 작업 바로 열기 · 메모 사진 바로 보이기
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const src = fs.readFileSync(new URL('../main.js', import.meta.url), 'utf8');
const method = name => { const a = src.indexOf(`\n    ${name}(`); assert.ok(a > 0, name); return src.slice(a, src.indexOf('\n    }\n', a) + 6); };
const T = new Function('return class T {' + ['_itemJobs', 'openItemJob', '_itemPhotoStrip'].map(method).join('') + '}')();

test('작업 줄은 생산처 id 를 갖고 눌러서 생산 현황을 연다', () => {
  const calls = []; const t = new T();
  t.vendors = [{ id: 'v1', name: '영진사', jobs: [{ item_id: 7, stage: '진행중' }] }];
  assert.equal(t._itemJobs({ id: 7 })[0].vid, 'v1');
  t.selectVendor = id => calls.push(['sel', id]); t.switchView = v => calls.push(['view', v]);
  t.venMode = 'list'; t.venDue = 'late'; t.openItemJob('v1');
  assert.deepEqual([t.venMode, t.venDue, calls], ['jobs', '', [['sel', 'v1'], ['view', 'vendors']]]);
  assert.match(src, /onclick="app\.openItemJob\('\$\{j\.vid\}'\)"/);
});

test('메모의 사진 줄만 미리보기로', () => {
  const t = new T(); t._vesc = String; t._jsq = String; t._safeFileUrl = u => 'signed:' + u;
  t._itemMemoText = () => '원단 확인\n![사진](a/b.jpg)\n[ ] 할 일';
  const h = t._itemPhotoStrip({ id: 1 });
  assert.equal((h.match(/<img /g) || []).length, 1); assert.ok(h.includes('signed:a/b.jpg'));
  t._itemMemoText = () => '글만'; assert.equal(t._itemPhotoStrip({ id: 1 }), '');
});
