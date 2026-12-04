import test from 'node:test';
import assert from 'node:assert/strict';
import { shootPlan, nextSampleState, isShootTitle } from '../shootCheck.js';

const today = '2026-12-03';
const items = [
    { id: 'a', name: '패딩', product_id: 'S1', status: '샘플 중' },
    { id: 'b', name: '바지', product_id: 'S1', status: '메인투입' },
    { id: 'c', name: '끝난것', product_id: 'S1', status: '출고완료' },
    { id: 'd', name: '시즌없음', product_id: null, status: '샘플 중' },
    { id: 'e', name: '모자', product_id: 'S2', status: '샘플 중' },
];

test('D-3 이내 미도착이면 경고, 출고완료 제품은 점검표에서 뺀다', () => {
    const r = shootPlan({ today, items, seasons: [], shoots: [{ id: 'n1', title: '촬영', due: '2026-12-05', seasonId: 'S1', samples: { a: '도착' } }] });
    const s = r.upcoming[0];
    assert.equal(s.d, 2); assert.equal(s.stage, 'D-3');
    assert.deepEqual(s.rows.map(x => [x.id, x.state]), [['a', '도착'], ['b', '미확인']]);
    assert.equal(s.notReady, 1); assert.equal(s.warn, true); assert.equal(r.warnN, 1);
});

test('전부 도착이면 경고 없음 · 7일 넘거나 지난 촬영·완료 촬영은 안 보인다', () => {
    const r = shootPlan({ today, items, seasons: [], shoots: [
        { id: 'n1', due: '2026-12-04', seasonId: 'S1', samples: { a: '도착', b: '도착' } },
        { id: 'n2', due: '2026-12-11', seasonId: 'S1' },
        { id: 'n3', due: '2026-12-02', seasonId: 'S1' },
        { id: 'n4', due: '2026-12-05', seasonId: 'S1', done: true },
    ] });
    assert.deepEqual(r.upcoming.map(x => x.id), ['n1']);
    assert.equal(r.upcoming[0].warn, false); assert.equal(r.upcoming[0].stage, 'D-1');
});

test('제품이 안 묶인 촬영은 D-3 이내면 경고(확인 불가)', () => {
    const r = shootPlan({ today, items, seasons: [], shoots: [{ id: 'n1', due: '2026-12-06', seasonId: null }] });
    assert.equal(r.upcoming[0].unlinked, true); assert.equal(r.upcoming[0].warn, true);
});

test('촬영일·오픈일 누락 시즌과 시즌 없는 제품 수', () => {
    const r = shootPlan({ today, items, toYmd: v => (v || '').replace(/\./g, '-'), seasons: [
        { id: 'S1', name: '26FW 3차', deadline: '2026.12.20' },
        { id: 'S2', name: '26SS 1차', deadline: '' },
        { id: 'S3', name: '빈 시즌', deadline: '' },
    ], shoots: [{ id: 'n1', due: '2026-12-30', seasonId: 'S1' }] });
    assert.deepEqual(r.missing, [{ id: 'S2', name: '26SS 1차', items: 1, noShoot: true, noOpen: true }]);
    assert.equal(r.orphanItems, 1);
});

test('상태 순환 · 촬영 제목 판별', () => {
    assert.equal(nextSampleState('미확인'), '도착');
    assert.equal(nextSampleState('도착'), '수선 중');
    assert.equal(nextSampleState('미도착'), '도착');
    assert.equal(isShootTitle('26FW 3차 · 촬영'), true);
    assert.equal(isShootTitle('촬영 셀렉본 (키즈)'), false);
});

import { shootFromNote, alertLines, toYmd } from '../shootCheck.js';
import { evaluate, load } from '../channel-bots/telegram/shoot-alert.mjs';

test('메모 변환 — 체크줄 전부 체크면 끝, 메타 시즌·샘플 읽기', () => {
    const n = { id: 1, title: '26FW 3차 · 촬영', product_id: null, body: '<!--p {"due":"2026.12.05","proj":"S1","samples":{"a":"도착"}}-->\n[x] 컷 리스트\n[ ] 모델 확정\n[ ] ' };
    assert.deepEqual(shootFromNote(n), { id: '1', src: 'note', title: '26FW 3차 · 촬영', due: '2026-12-05', done: false, seasonId: 'S1', samples: { a: '도착' } });
    assert.equal(shootFromNote({ ...n, body: n.body.replace(/\[ \]/g, '[x]') }).done, true);
    assert.equal(toYmd('2026.1.2'), '2026-01-02');
});

test('알림 글 — 보낼 날만(경고·D-7/3/1·월요일 누락), 평일 누락만 있으면 안 보냄', () => {
    const base = { today, items, toYmd: v => (v || '').replace(/\./g, '-'), seasons: [{ id: 'S2', name: '26SS 1차', deadline: '' }] };
    const quiet = shootPlan({ ...base, shoots: [{ id: 'n', title: '촬영', due: '2026-12-08', seasonId: 'S1' }] });   // D-5
    assert.equal(alertLines(quiet), '');
    assert.match(alertLines(quiet, { monday: true }), /미등록 시즌 1개: 26SS 1차\(촬영·오픈\)/);
    const warn = shootPlan({ ...base, shoots: [{ id: 'n', title: '26FW 촬영', due: '2026-12-06', seasonId: 'S1', samples: { a: '도착' } }] });   // D-3
    const t = alertLines(warn);
    assert.match(t, /🔴 26FW 촬영 — 2026-12-06 \(D-3\)/); assert.match(t, /미도착 1\/2: 바지\(미확인\)/); assert.match(t, /연기 여부/);
});

test('스크립트 — 조직을 걸어 읽기만 하고, 테스트 시즌·셀렉 메모는 뺀다', async () => {
    const calls = [];
    const f = async u => { calls.push(u); const t = u.split('/rest/v1/')[1].split('?')[0];
        const data = { notes: [{ id: 1, title: '촬영', body: '<!--p {"due":"2026-12-05","proj":"S1"}-->' }, { id: 2, title: '촬영 셀렉', body: '<!--p {"due":"2026-12-04","proj":"S1"}-->' }],
            reminders: [], product_items: items, products: [{ id: 'S1', name: 'A', deadline: '2026.12.20' }, { id: 'S9', name: '[테스트] x', deadline: '' }] }[t];
        return { ok: true, json: async () => data }; };
    const org = '11111111-2222-3333-4444-555555555555';
    const d = await load({ url: 'https://x', key: 'k', orgId: org, fetch: f });
    assert.ok(calls.every(u => u.includes(`org_id=eq.${org}`)));
    const r = evaluate(d, Date.parse('2026-12-03T01:00:00Z'));
    assert.deepEqual(r.sp.upcoming.map(s => s.id), ['1']);
    assert.ok(!r.sp.missing.some(m => m.id === 'S9'));
    await assert.rejects(load({ url: 'https://x', key: 'k', orgId: '', fetch: f }), /ORG_ID/);
});

import { withSample } from '../shootCheck.js';
test('샘플 저장 본문 — 다른 메타·체크줄 보존, 최신본 위에 얹기', () => {
    const b = '<!--p {"status":"진행","due":"2026-12-05","links":[1],"samples":{"a":"도착"}}-->\n[x] 컷 리스트\n[ ] 모델';
    const out = withSample(b, 'b', '미도착');
    assert.equal(out, '<!--p {"status":"진행","due":"2026-12-05","links":[1],"samples":{"a":"도착","b":"미도착"}}-->\n[x] 컷 리스트\n[ ] 모델');
    assert.equal(withSample('그냥 글', 'a', '도착'), '<!--p {"samples":{"a":"도착"}}-->\n그냥 글');
});
test('D-0 촬영은 샘플이 다 와도 당일 알림', () => {
    const sp = shootPlan({ today, items, seasons: [], shoots: [{ id: 'n', title: '촬영', due: today, seasonId: 'S1', samples: { a: '도착', b: '도착' } }] });
    assert.match(alertLines(sp), /촬영 — 2026-12-03 \(D-0\)\n  샘플 2개 모두 도착/);
});
test("메타 값에 '-->' 가 있어도 저장 뒤 다시 읽힌다", () => {
    const b = '<!--p {"due":"2026-12-05","proj":"S1","who":"A --\\u003e B"}-->\n본문';
    const n = shootFromNote({ id: 1, title: '촬영', body: withSample(b, 'a', '도착') });
    assert.equal(n.due, '2026-12-05'); assert.equal(n.seasonId, 'S1'); assert.deepEqual(n.samples, { a: '도착' });
});
