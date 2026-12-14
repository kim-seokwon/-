import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const main = fs.readFileSync(new URL('../main.js', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../style.css', import.meta.url), 'utf8');

const method = name => {
  const m = new RegExp(`\\n    (async )?${name}\\(`).exec(main);
  assert.ok(m, `${name} 없음`);
  const a = m.index + 1;
  const b = main.indexOf('\n    }\n', a) + 6;
  return eval(`(${main.slice(a, b).trim().replace(new RegExp(`^(async )?${name}\\(`), (_, as) => `${as || ''}function ${name}(`)})`);
};

const failingCtx = previous => ({
  orders: previous,
  _ordersLoaded: Array.isArray(previous),
  _ordersLoading: false,
  _canOrderRows: () => true,
  _reloadSalesAgg: async () => {},
  _scheduleOrdersRetry: () => false,
  requestRender() {},
  showToast() {},
  supabase: {
    from: () => ({
      select() { return this; },
      order() { return this; },
      async limit() { return { data: null, error: new Error('주문 API 실패') }; },
    }),
  },
});

test('주문 첫 조회 실패는 0건이 아니라 실패 상태로 남긴다', async () => {
  const loadOrders = method('loadOrders');
  const ctx = failingCtx(undefined);
  await loadOrders.call(ctx);
  assert.equal(ctx._ordersLoaded, true);
  assert.equal(ctx._ordersLoading, false);
  assert.match(ctx._ordersError.message, /주문 API 실패/);
  assert.deepEqual(ctx.orders, []);
});

test('새로고침 실패는 직전 정상 주문을 지우지 않는다', async () => {
  const loadOrders = method('loadOrders');
  const old = [{ id: 'old-good' }];
  const ctx = failingCtx(old);
  await loadOrders.call(ctx);
  assert.equal(ctx.orders, old);
  assert.ok(ctx._ordersError);
});

test('홈은 준비·실패를 0원·0건과 구분하고 재시도를 제공한다', () => {
  assert.match(main, /const ordersPending = !this\._ordersLoaded/);
  assert.match(main, /const ordersFailed = !!this\._ordersError/);
  assert.match(main, /주문을 불러오지 못했습니다\. 0건이 아닙니다/);
  assert.match(main, /monthOrdersText = \(ordersPending \|\| ordersFailed\) \? '…'/);
  assert.match(main, /현재 빈칸은 0원·0건이 아닙니다/);
  assert.match(main, /const orderCountF = n => summaryUnavailable \? '—'/);
  assert.match(main, /매출 집계 확인 필요/);
  assert.match(css, /\.home-orders-state\.failed/);
  assert.match(css, /\.home-load-failed/);
});

test('밀린 일 띠는 접기 없이 전체 보기만 남긴다', () => {
  const a = main.indexOf('    _backlogBar(view) {');
  const b = main.indexOf('    openBacklog() {', a);
  const bar = main.slice(a, b);
  assert.match(bar, />전체 보기<\/button>/);
  assert.doesNotMatch(bar, /backlog-fold|toggleBacklogFold|bhas_backlog_folded|접기|펼치기/);
  assert.doesNotMatch(css, /\.backlog-fold|\.backlog-bar\.folded/);
});

test('홈 밀린 일은 팝업 없이 전체 목록을 상시 표시하고 0건이면 사라진다', () => {
  const backlogBar = method('_backlogBar');
  const row = id => ({ id, severity: 'danger', title: `일 ${id}`, detail: `사유 ${id}` });
  const ctx = {
    currentUser: { role: 'STAFF' }, _backlogLoading: false,
    _backlogItems: () => [row('a'), row('b'), row('c')],
    _vesc: String,
  };
  const home = backlogBar.call(ctx, 'home');
  assert.match(home, /class="backlog-home danger"/);
  assert.match(home, /밀린 일 3/);
  assert.equal((home.match(/class="backlog-row/g) || []).length, 3);
  assert.match(home, /goBacklog\('a'\)/);
  assert.match(home, /goBacklog\('b'\)/);
  assert.match(home, /goBacklog\('c'\)/);
  assert.doesNotMatch(home, /전체 보기|openBacklog|닫기|접기/);

  ctx._backlogItems = () => [];
  assert.equal(backlogBar.call(ctx, 'home'), '');

  ctx._backlogItems = () => [row('a'), row('b')];
  const other = backlogBar.call(ctx, 'orders');
  assert.match(other, /전체 보기/);
  assert.equal((other.match(/class="backlog-row/g) || []).length, 0);
  assert.match(other, /goBacklog\('a'\)/);
  assert.match(css, /\.backlog-home\{[^}]*margin:0 14px 14px/);
  assert.match(css, /@media\(max-width:768px\)[^\n]*\.backlog-home\{margin:0 14px 10px/);
});

test('주문 자동 재시도는 일시 실패만 2회이고 권한 오류는 반복하지 않는다', () => {
  const schedule = method('_scheduleOrdersRetry');
  const timers = [];
  const oldSet = globalThis.setTimeout;
  const oldClear = globalThis.clearTimeout;
  globalThis.setTimeout = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
  globalThis.clearTimeout = () => {};
  try {
    const ctx = { _ordersError: new Error('timeout'), _ordersLoading: false, loadOrders() {} };
    assert.equal(schedule.call(ctx, ctx._ordersError), true);
    assert.equal(schedule.call(ctx, ctx._ordersError), true);
    assert.equal(schedule.call(ctx, ctx._ordersError), false);
    assert.deepEqual(timers.map(t => t.ms), [2000, 6000]);
    assert.equal(schedule.call({ loadOrders() {} }, new Error('permission denied')), false);
    assert.equal(schedule.call({ loadOrders() {} }, new Error('401 JWT expired')), false);
  } finally {
    globalThis.setTimeout = oldSet;
    globalThis.clearTimeout = oldClear;
  }
  const loadSrc = main.slice(main.indexOf('    async loadOrders() {'), main.indexOf('\n    // 홈', main.indexOf('    async loadOrders() {')));
  assert.doesNotMatch(loadSrc, /스키마 설치 필요할 수 있음/);
  assert.match(loadSrc, /잠시 후 자동으로 다시 시도합니다/);
});

test('홈 첫 주문 조회는 화면에 필요한 칸만 받고 큰 raw 원문을 제외한다', () => {
  const loadSrc = main.slice(main.indexOf('    async loadOrders() {'), main.indexOf('\n    // 홈', main.indexOf('    async loadOrders() {')));
  assert.match(loadSrc, /const ORDER_BOOT_COLS = '/);
  assert.match(loadSrc, /\.select\(ORDER_BOOT_COLS\)/);
  assert.doesNotMatch(loadSrc, /\.select\('\*'\)/);
  const cols = loadSrc.match(/const ORDER_BOOT_COLS = '([^']+)'/)?.[1]?.split(',') || [];
  for (const key of ['id', 'channel', 'mall_key', 'order_id', 'order_date', 'buyer_name', 'receiver_name', 'receiver_phone', 'receiver_zipcode', 'receiver_address', 'pay_amount', 'channel_status', 'op_status', 'status', 'courier', 'invoice_no', 'memo', 'order_amount', 'actual_paid_amount', 'refund_amount', 'refunded_at', 'fin_order_amount', 'fin_unpaid']) {
    assert.ok(cols.includes(key), `필수 주문 칸 누락: ${key}`);
  }
  assert.ok(!cols.includes('raw'));
  assert.ok(loadSrc.indexOf('.select(ORDER_BOOT_COLS)') < loadSrc.indexOf('aggP = this._reloadSalesAgg(true)'), '핵심 주문 요청보다 매출 뷰를 먼저 시작하면 안 됨');
  assert.match(loadSrc, /if \(!aggP\) aggP = this\._reloadSalesAgg\(true\)/, '주문 실패 때도 매출 집계는 독립 시도');
  assert.match(main, /Promise\.all\(\[this\.loadOrders\(\), this\.loadInitialData\(\), this\.loadMalls\(\)\]\)/, '초기 요청도 주문을 먼저 발사해야 함');
});
