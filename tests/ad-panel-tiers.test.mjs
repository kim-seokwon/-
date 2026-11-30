//  145 판정 4단계·테스트 단계·토비 보류 (11-30 사장님)
import test from 'node:test';
import assert from 'node:assert/strict';
import { panelVerdict, upStep, ruleText, buildPanel, panelHtml, AUTO_KILL } from '../adPanel.js';

const R = { test_daily_budget: 15000, min_days: 2, min_spend: 15000, up_big_max: 499, up_max: 700, stop_over: 999, up_big_pct: 40, up_pct: 20, on_hold: false };

test('4단계 경계: 499 +40% · 500/700 +20% · 701/999 유지 · 1,000 중단', () => {
    const k = cpf => [panelVerdict(cpf * 10, 10, R), upStep(cpf, R)];
    assert.deepEqual(k(499), ['up', 40]);
    assert.deepEqual(k(500), ['up', 20]);
    assert.deepEqual(k(700), ['up', 20]);
    assert.deepEqual(k(701), ['keep', null]);
    assert.deepEqual(k(999), ['keep', null]);
    assert.deepEqual(k(1000), ['stop', null]);
    assert.equal(panelVerdict(15000, 0, R), 'stop');
});
test('옛 3단 판정선(up_big_max 없음)은 증액 폭 표시 없음', () => {
    assert.equal(upStep(300, { up_max: 800, stop_over: 1000 }), null);
});
test('보류 브랜드는 지출 유무와 상관없이 보류', () => {
    assert.equal(panelVerdict(15000, 1, { ...R, on_hold: true }), 'hold');
    assert.equal(panelVerdict(0, 0, { ...R, on_hold: true }), 'hold');
    assert.match(ruleText({ ...R, on_hold: true }), /보류/);
});
test('판정선 문구에 테스트 예산·4단계가 다 나온다', () => {
    assert.equal(ruleText(R), '테스트 하루 15,000원 × 2일 → 499원 이하 +40% · 700원 이하 +20% · 999원까지 유지 · 넘으면 중단');
});

const B = [{ id: 'b1', name: '하이헤이호' }];
const now = Date.parse('2026-11-30T03:00:00Z');   // KST 11-30, 어제 11-29
const link = (id, start, status = 'ACTIVE') => ({ ad_id: 'a' + id, adset_id: id, adset_name: 'hhh_' + id, adset_status: status, brand_id: 'b1', adset_start: start + 'T00:00:00+09:00', daily_budget: 15000 });
const day = (id, d, spend, follows) => ({ ad_id: 'a' + id, day: d, spend, follows });

test('테스트 단계: 켜진 세트가 2일을 다 채우기 전엔 판정하지 않는다(어제 시작 = 2/2일째 테스트 중)', () => {
    const g = buildPanel({ links: [link('n', '2026-11-29'), link('o', '2026-11-28')], daily: [day('n', '2026-11-29', 15000, 40), day('o', '2026-11-29', 15000, 40)], rulesBy: { b1: R }, brands: B, now });
    const s = Object.fromEntries(g[0].sets.map(x => [x.adset_id, x]));
    assert.equal(s.n.kind, 'test'); assert.equal(s.n.testDay, 2);
    assert.equal(s.o.kind, 'up'); assert.equal(s.o.step, 40);   // 11-28~29 다 채움 → 어제 375원 → +40%
});
test('화면: 증액 +40% 배지 · 테스트 n/2일 배지 · 자동끄기 기준 한 줄', () => {
    const g = buildPanel({ links: [link('n', '2026-11-30'), link('o', '2026-11-27')], daily: [day('o', '2026-11-29', 4000, 10)], rulesBy: { b1: R }, brands: B, now });
    const h = panelHtml({ groups: g, now });
    assert.match(h, /증액 \+40%/);
    assert.match(h, /테스트 중 1\/2일/);
    assert.match(h, new RegExp(`오늘 지출 ${AUTO_KILL.today.toLocaleString('en-US')}원 이상`));
});

// ── 145 교차검수 반려 보완: 토비 보류·4단계가 세 경로에서 같다 ──
import { judge } from '../adReport.js';
import { setReadiness } from '../mktStatus.js';
const R4 = { min_days: 2, min_spend: 15000, test_daily_budget: 15000, up_big_max: 499, up_big_pct: 40, up_max: 700, up_pct: 20, stop_over: 999, early_mult: 2 };
const NOW = Date.parse('2026-11-30T03:00:00Z');
const ST = { last_ok_at: '2026-11-30T02:00:00Z' };
const card = (spend, fol) => ({ any_active: true, currencies: ['KRW'], done_days: 2, done_spend: spend, done_follows: fol, first_day: '2026-11-27', done_until: '2026-11-28' });
const daily = (spend, fol) => ({ daily: [{ spend: spend / 2, follows: fol / 2 }, { spend: spend / 2, follows: fol / 2 }] });

test('145 보류: 지출 0·있음 모두 판정판·게시물·마케팅 세 경로 보류', () => {
    const H = { ...R4, on_hold: true };
    assert.equal(panelVerdict(0, 0, H), 'hold');
    assert.equal(panelVerdict(30000, 3, H), 'hold');
    assert.equal(judge(card(30000, 3), H, { state: ST, now: NOW }).kind, 'hold');
    assert.equal(judge(card(0, 0), H, { state: ST, now: NOW }).kind, 'hold');
    const m = setReadiness(daily(30000, 3), H);
    assert.equal(m.ok, false); assert.equal(m.hold, 'onhold');
});

test('145 4단계: CPF 499/500/700/701/999/1000 판정판·게시물 카드 결과 일치', () => {
    const cases = [[499, 'up', 40], [500, 'up', 20], [700, 'up', 20], [701, 'keep', null], [999, 'keep', null], [1000, 'stop', null]];
    for (const [cpf, kind, step] of cases) {
        const sp = cpf * 100;
        assert.equal(panelVerdict(sp, 100, R4), kind, `panel ${cpf}`);
        const v = judge(card(sp, 100), R4, { state: ST, now: NOW });
        assert.equal(v.kind, kind, `judge ${cpf}`);
        assert.equal(v.step ?? null, step, `judge step ${cpf}`);
        assert.equal(upStep(cpf, R4), step, `upStep ${cpf}`);
        if (step) assert.match(v.label, new RegExp(`\\+${step}%`));
    }
});
