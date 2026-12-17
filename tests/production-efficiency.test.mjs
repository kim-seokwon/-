import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  suggestedProductionQty, productionEligibility, productionRows, progressPatches, clonedTechPack,
} from '../productionEfficiency.js';

test('연결 견적 수량을 생산 투입 발주수량으로 제안한다', () => {
  const item = { id: 'i1', quote_id: 'q1' };
  assert.equal(suggestedProductionQty(item, [{ id: 'q1', items: [{ qty: 100 }, { qty: 100 }] }]), 100);
  assert.equal(suggestedProductionQty({ id: 'i2' }, [{ item_id: 'i2', items: [{ qty: 25 }] }]), 25);
  assert.equal(suggestedProductionQty(item, [{ id: 'q1', items: [{ qty: 60 }, { qty: 40 }] }]), null);
  assert.equal(suggestedProductionQty(item, []), null);
});

test('일괄 생산 투입은 준비된 제품만 고르고 제품별 수량을 행에 보존한다', () => {
  const items = [
    { id: 'a', name: 'A', vendor_id: 'v1', tech_pack_id: 't1', status: '메인투입' },
    { id: 'b', name: 'B', vendor_id: 'v1', tech_pack_id: 't2', status: '샘플' },
    { id: 'c', name: 'C', vendor_id: null, tech_pack_id: 't3' },
  ];
  const plan = productionEligibility(items, ['a', 'b', 'c'], [{ item_id: 'b', status: 'active' }]);
  assert.deepEqual(plan.ready.map(x => x.id), ['a']);
  assert.deepEqual(plan.skipped.map(x => x.reason), ['이미 생산 진행 중', '공장 미지정']);
  const rows = productionRows(plan.ready, { a: '120' });
  assert.equal(rows[0].qty, 120);
  assert.equal(rows[0].item_id, 'a');
  assert.equal(rows[0].job_type, '본생산');
  assert.throws(() => productionRows(plan.ready, { a: '' }), /발주수량/);
});

test('선택 작업마다 다른 완료수량과 공통 확인일을 만든다', () => {
  const jobs = [{ id: 'j1', title: '봉제', qty: 100 }, { id: 'j2', title: '워싱', qty: 80 }];
  const out = progressPatches(jobs, { j1: 90, j2: 70 }, '2026-12-17', 'staff-1');
  assert.deepEqual(out.map(x => x.patch.done_qty), [90, 70]);
  assert.equal(out[0].patch.checked_at, '2026-12-17T12:00:00+09:00');
  assert.equal(out[0].patch.checked_by, 'staff-1');
  assert.throws(() => progressPatches(jobs, { j1: '', j2: 70 }, '2026-12-17', 'staff-1'), /완료수량을 입력/);
  assert.throws(() => progressPatches(jobs, { j1: 101, j2: 70 }, '2026-12-17', 'staff-1'), /발주수량 100/);
  assert.equal(progressPatches([{ id: 'j3', title: '수량 미기록', qty: null }], { j3: 25 }, '2026-12-17', 'staff-1')[0].patch.done_qty, 25);
});

test('작업지시서 복제는 원본을 바꾸지 않고 이름을 구분하며 품번은 비운다', () => {
  const src = { id: 't1', style_name: '25FW 후드', brand_id: 'b1', config: { styleName: '25FW 후드', styleNo: 'H-01', spec: { fabric: '면' } } };
  const copy = clonedTechPack(src);
  assert.equal(copy.config.styleName, '25FW 후드 복사본');
  assert.equal(copy.config.styleNo, '');
  copy.config.spec.fabric = '기모';
  assert.equal(src.config.spec.fabric, '면');
  assert.equal(copy.brand_id, 'b1');
});

test('화면은 단건·일괄 투입, 생산 일괄 기록, 작업지시서 복제 진입점을 제공한다', () => {
  const main = fs.readFileSync(new URL('../main.js', import.meta.url), 'utf8');
  assert.match(main, /bulkItemsToVendor\(\)/);
  assert.match(main, /saveProductionInsert\(\)/);
  assert.match(main, /showBulkJobProgress\(\)/);
  assert.match(main, /saveBulkJobProgress\(\)/);
  assert.match(main, /cloneTechPack\('\$\{t\.id\}'\)/);
  assert.match(main, /발주수량은 여기서 한 번만 확인하면 후속 화면에 그대로 표시됩니다/);
});
