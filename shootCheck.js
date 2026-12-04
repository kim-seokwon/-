//  촬영 안전장치 (12-03 사장님: "수요일 촬영 잡았는데 샘플이 안 나와 촬영 못함 —
//  캘린더에 촬영일·오픈일 등록 안 되어 있으면 알림, 촬영 며칠 전 체크리스트로 샘플 어디까지 됐는지 체크")
//  ② 촬영 D-7·D-3·D-1 샘플 점검표 · ① 촬영일·오픈일 등록 누락 · ③ D-3 이내 미도착 → 연기 판단
//  화면·저장과 떼어 둔 순수 함수다(tests/shoot-check.test.mjs).

export const SAMPLE_STATES = ['도착', '수선 중', '미도착'];
const DONE_ITEM = new Set(['출고완료', '보류']);
export const isLiveItem = i => !DONE_ITEM.has(String(i?.status || ''));
export const isShootTitle = t => /촬영/.test(String(t || '')) && !/셀렉|레퍼런스/.test(String(t || ''));

//  미확인 → 도착 → 수선 중 → 미도착 → 도착 …
export function nextSampleState(cur) {
    const i = SAMPLE_STATES.indexOf(cur);
    return SAMPLE_STATES[(i + 1) % SAMPLE_STATES.length];
}

const dayDiff = (ymd, today) => Math.round((Date.parse(ymd + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86400000);

/**
 * @param shoots  [{ id, title, due:'YYYY-MM-DD', done:bool, seasonId, samples:{itemId:state} }]
 * @param items   product_items
 * @param seasons [{ id, name, deadline }]  (deadline = 오픈일, '2026.11.20' 형식도 받음)
 * @param today   'YYYY-MM-DD'
 * @param toYmd   날짜 정규화 함수
 */
export function shootPlan({ shoots = [], items = [], seasons = [], today, toYmd = x => x, horizon = 7 }) {
    const live = items.filter(isLiveItem);
    const upcoming = shoots
        .filter(s => !s.done && s.due)
        .map(s => ({ ...s, d: dayDiff(s.due, today) }))
        .filter(s => s.d >= 0 && s.d <= horizon)
        .sort((a, b) => a.d - b.d)
        .map(s => {
            const its = s.seasonId ? live.filter(i => String(i.product_id || '') === String(s.seasonId)) : [];
            const rows = its.map(i => ({ id: i.id, name: i.name || '', status: i.status || '', state: (s.samples || {})[i.id] || '미확인' }));
            const notReady = rows.filter(r => r.state !== '도착');
            //  ③ D-3 이내인데 도착 안 한 샘플이 있거나, 묶인 제품이 없어 확인 자체가 안 되면 경고
            const warn = s.d <= 3 && (notReady.length > 0 || !rows.length);
            const stage = s.d <= 1 ? 'D-1' : (s.d <= 3 ? 'D-3' : 'D-7');
            return { ...s, rows, notReady: notReady.length, warn, stage, unlinked: !s.seasonId };
        });
    //  ① 진행 중 제품이 있는 시즌인데 촬영일·오픈일이 없다
    const shootSeason = new Set(shoots.filter(s => s.due && s.seasonId).map(s => String(s.seasonId)));
    const missing = seasons.map(p => {
        const n = live.filter(i => String(i.product_id || '') === String(p.id)).length;
        if (!n) return null;
        const open = toYmd(p.deadline) || live.find(i => String(i.product_id || '') === String(p.id) && i.open_date)?.open_date || '';
        const noShoot = !shootSeason.has(String(p.id));
        const noOpen = !open;
        return (noShoot || noOpen) ? { id: p.id, name: p.name || '', items: n, noShoot, noOpen } : null;
    }).filter(Boolean);
    const orphanItems = live.filter(i => !i.product_id).length;
    return { upcoming, missing, orphanItems, warnN: upcoming.filter(s => s.warn).length };
}

//  ── 화면(main.js)과 텔레그램 알림(channel-bots/telegram/shoot-alert.mjs)이 같이 쓰는 변환 ──
export const toYmd = v => {
    const m = String(v || '').trim().match(/(\d{4})[.\-/\s]+(\d{1,2})[.\-/\s]+(\d{1,2})/);
    return m ? `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}` : '';
};
const META_RE = /^<!--p (.*?)-->\n?/;
export function noteMeta(n) {
    const m = String(n?.body || '').match(META_RE);
    try { return (m && JSON.parse(m[1])) || {}; } catch (_e) { return {}; }
}
//  메모 체크줄 '[ ] …' / '[x] …' — 내용 있는 줄만(main.js _lineTodos 와 같은 규칙)
function checkLines(body) {
    return String(body || '').replace(META_RE, '').split('\n')
        .map(l => l.match(/^(\s*)\[( |x|X)?\]\s?(.*)$/)).filter(m => m && m[3].trim())
        .map(m => (m[2] || ' ').toLowerCase() === 'x');
}
//  촬영 메모 → 점검 단위. 끝남 = 체크줄이 있으면 전부 체크, 없으면 상태 '완료'
export function shootFromNote(n) {
    const m = noteMeta(n), td = checkLines(n.body);
    return { id: String(n.id), src: 'note', title: n.title || '촬영', due: toYmd(m.due),
        done: td.length ? td.every(Boolean) : m.status === '완료',
        seasonId: m.proj || n.product_id || null, samples: m.samples || {} };
}
export const shootFromReminder = r => ({ id: String(r.id), src: 'rem', title: r.title, due: toYmd(r.due_date),
    done: !!r.done, seasonId: r.product_id || null, samples: {} });
export const isTestSeason = p => String(p?.name || '').includes('[테스트]');

//  텔레그램 한 장. 보낼 게 없으면 '' — 매일 보내지 않고 ③경고·D-7/3/1 당일·월요일 누락 요약 때만.
export function alertLines(sp, { monday = false } = {}) {
    const L = [];
    const hit = sp.upcoming.filter(s => s.warn || [7, 3, 1, 0].includes(s.d));
    hit.forEach(s => {
        const head = `${s.warn ? '🔴' : '📸'} ${s.title} — ${s.due} (D-${s.d})`;
        if (s.unlinked) { L.push(head, '  시즌 연결 안 됨 → 필요한 샘플을 알 수 없음. 대시보드에서 시즌을 연결하세요.'); return; }
        if (!s.rows.length) { L.push(head, '  이 시즌에 진행 중 제품 없음'); return; }
        const bad = s.rows.filter(r => r.state !== '도착');
        L.push(head, bad.length ? `  샘플 미도착 ${bad.length}/${s.rows.length}: ${bad.slice(0, 8).map(r => `${r.name}(${r.state})`).join(', ')}${bad.length > 8 ? ' …' : ''}` : `  샘플 ${s.rows.length}개 모두 도착`);
        if (s.warn) L.push('  → 촬영 연기 여부를 오늘 정하세요');
    });
    if ((monday || L.length) && (sp.missing.length || sp.orphanItems)) {
        L.push('', `📅 촬영일·오픈일 미등록 시즌 ${sp.missing.length}개${sp.missing.length ? ': ' + sp.missing.slice(0, 6).map(m => `${m.name}(${[m.noShoot ? '촬영' : '', m.noOpen ? '오픈' : ''].filter(Boolean).join('·')})`).join(', ') : ''}`);
        if (sp.orphanItems) L.push(`시즌 없는 진행 중 제품 ${sp.orphanItems}개 — 점검에서 빠짐`);
    }
    return L.length ? ['[촬영 점검]', ...L].join('\n') : '';
}

//  샘플 하나만 바꾼 본문 — 메타의 다른 값·본문 체크줄은 그대로(동시 편집 재시도 때 최신 본문 위에 다시 얹는다)
export function withSample(body, itemId, state) {
    const b = String(body || ''), m = b.match(META_RE);
    let meta = {};
    if (m) { try { meta = JSON.parse(m[1]) || {}; } catch (_e) { meta = {}; } }
    meta = { ...meta, samples: { ...(meta.samples || {}), [itemId]: state } };
    //  main.js _joinNote 와 같은 이스케이프 — 값에 '-->' 가 있어도 메타 주석이 안 끊긴다
    return `<!--p ${JSON.stringify(meta).replace(/-->/g, '--\\u003e')}-->\n` + b.replace(META_RE, '');
}
