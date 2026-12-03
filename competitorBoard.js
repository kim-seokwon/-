//  경쟁사 순위판 · 브랜드 한 장 · 조간 '경쟁사 인스타' — 화면 없이 계산만 하는 순수 함수들.
//   글 = news_items kind='competitor_post' (meta.likes · meta.comments · meta.name, competitor_id)
//   지표 = competitor_snapshots (snap_date · followers)
//   LLM 없이 정규식으로만 오픈 일정을 뽑는다.

const DAY = 864e5;
const KST = 9 * 36e5;

export const POST_DAYS = 7;          // 조간·뉴스 '경쟁사 인스타' 칸은 최근 7일
export const POST_TOP = 8;           // 반응 큰 순 상위 몇 개
export const RANK_TOP = 10;          // 순위판 기본 줄 수(나머지는 더보기)
export const SPIKE_X = 2;            // 그 브랜드 평소(중앙값)의 몇 배면 '튄 글'
export const SPIKE_MIN_GAP = 10;     // 작은 계정이 3→7 처럼 튀는 건 빼려고 최소 차이
export const SPIKE_MIN_POSTS = 4;    // 평소를 말하려면 글이 이만큼은 있어야

export const engOf = p => {
    const m = (p && p.meta) || {};
    return (Number(m.likes) || 0) + (Number(m.comments) || 0);
};
const tsOf = p => { const t = Date.parse((p && (p.published_at || p.created_at)) || ''); return Number.isNaN(t) ? null : t; };
const kstYmd = ms => new Date(ms + KST).toISOString().slice(0, 10);
const ymdNum = ymd => Date.parse(ymd + 'T00:00:00Z') / DAY;

//  최근 N일 경쟁사 글을 반응(좋아요+댓글) 큰 순으로
export function topPosts(posts, { days = POST_DAYS, top = POST_TOP, now = Date.now() } = {}) {
    const since = now - days * DAY;
    return (posts || [])
        .filter(p => { const t = tsOf(p); return t != null && t >= since && t <= now + DAY; })
        .sort((a, b) => engOf(b) - engOf(a) || (tsOf(b) - tsOf(a)))
        .slice(0, top);
}

//  글 → 브랜드 이름 (competitors 표 > 글에 적힌 meta.name > 작성자)
export function nameOfPost(p, comps) {
    const c = (comps || []).find(x => x.id === p.competitor_id);
    return (c && c.name) || (p.meta && p.meta.name) || p.author || '';
}

// ── 순위판 ─────────────────────────────────────────────
//  지금 = 가장 최근 스냅샷. 견줄 것 = 7일 전에 가장 가까운 스냅샷(7일 넘은 건 안 쓴다).
//  기록이 7일이 안 되면 있는 만큼(span 일)으로 견주고, 하루치뿐이면 변화 없음(null).
export function followerChange(snaps) {
    const s = (snaps || []).filter(x => x && x.snap_date && x.followers != null)
        .slice().sort((a, b) => String(b.snap_date).localeCompare(String(a.snap_date)));
    if (!s.length) return { followers: null, delta: null, span: 0, since: null };
    const now = s[0], n0 = ymdNum(now.snap_date);
    const base = s.slice(1).filter(x => n0 - ymdNum(x.snap_date) <= 7)
        .sort((a, b) => String(a.snap_date).localeCompare(String(b.snap_date)))[0];
    if (!base) return { followers: now.followers, delta: null, span: 0, since: now.snap_date };
    return { followers: now.followers, delta: now.followers - base.followers,
             span: n0 - ymdNum(base.snap_date), since: base.snap_date };
}

//  변화 큰 순(늘었든 줄었든 크기로) → 변화 없으면 팔로워 많은 순
export function rankCompetitors(comps, snaps) {
    const by = {};
    (snaps || []).forEach(s => { (by[s.competitor_id] = by[s.competitor_id] || []).push(s); });
    return (comps || []).map(c => ({ ...c, ...followerChange(by[c.id]) }))
        .sort((a, b) => {
            const da = a.delta == null ? -1 : Math.abs(a.delta), db = b.delta == null ? -1 : Math.abs(b.delta);
            if (db !== da) return db - da;
            return (b.followers ?? -1) - (a.followers ?? -1) || String(a.name || '').localeCompare(String(b.name || ''), 'ko');
        });
}
//  스냅샷이 처음 쌓인 날 — '기록 시작 10-22' 안내용
export function snapStart(snaps) {
    const d = (snaps || []).map(s => s.snap_date).filter(Boolean).sort()[0];
    return d || null;
}

// ── 고객 반응 · 튄 글 ─────────────────────────────────
export function median(nums) {
    const a = nums.slice().sort((x, y) => x - y);
    if (!a.length) return null;
    return a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2;
}
//  한 브랜드 글들의 평소(중앙값)와 튄 글 표시. 글이 적으면 평소를 말하지 않는다.
export function reactionStats(posts) {
    const engs = (posts || []).map(engOf);
    const usual = engs.length >= SPIKE_MIN_POSTS ? median(engs) : null;
    const spikes = new Map();
    if (usual != null) (posts || []).forEach(p => {
        const e = engOf(p);
        if (e >= usual * SPIKE_X && e - usual >= SPIKE_MIN_GAP) spikes.set(p.id, usual > 0 ? e / usual : null);
    });
    const avg = engs.length ? engs.reduce((s, x) => s + x, 0) / engs.length : null;
    return { usual, avg, count: engs.length, spikes };
}

// ── 이슈: 브랜드 이름이 든 기사 ────────────────────────
//  '오유(OU)' 처럼 괄호 붙은 이름은 앞 이름으로 찾는다. 두 글자 미만이면 엉뚱한 게 걸려 찾지 않는다.
export function searchName(name) {
    const n = String(name || '').replace(/\(.*?\)/g, ' ').replace(/[%,()*\\.:"]/g, ' ').replace(/\s+/g, ' ').trim();
    return n.length >= 2 ? n : '';
}
export function brandIssues(items, name) {
    const n = searchName(name).replace(/\s+/g, '').toLowerCase();
    if (!n) return [];
    const seen = new Set();
    return (items || []).filter(x => x.kind !== 'competitor_post' && x.kind !== 'own')
        .filter(x => String(`${x.title || ''} ${x.snippet || ''}`).replace(/\s+/g, '').toLowerCase().includes(n))
        .filter(x => { const k = x.url || x.id; if (seen.has(k)) return false; seen.add(k); return true; })
        .sort((a, b) => (tsOf(b) || 0) - (tsOf(a) || 0));
}

// ── 오픈 일정 (정규식) ───────────────────────────────
const KIND_RE = [
    ['프리오더', /프리\s?오더|pre[\s-]?order/i],
    ['드롭', /드롭|\bdrop\b/i],
    ['발매', /발매|출시|런칭|launch/i],
    ['오픈', /오픈|\bopen\b|판매\s?시작/i],
];
const ANY_KIND = /프리\s?오더|pre[\s-]?order|드롭|\bdrop\b|발매|출시|런칭|launch|오픈|\bopen\b|판매\s?시작/ig;
//  10/22 · 10.22 · 10월 22일 (뒤에 '만'·'%'·숫자가 붙으면 날짜 아님)
const DATE_RE = /(?<![\d.])(1[0-2]|0?[1-9])\s*(?:[./]|월\s*)\s*(3[01]|[12]\d|0?[1-9])(?:\s*일)?(?![\d만%])/g;
const REL_RE = /(오늘|금일|잠시\s?후|이따|내일|명일|모레)/g;
const REL_DAYS = { 오늘: 0, 금일: 0, 잠시후: 0, '잠시 후': 0, 이따: 0, 내일: 1, 명일: 1, 모레: 2 };
//  오후 2시 · 밤 11시 · 2pm · 12:00 pm · 10:00 AM · 8PM · 11:00
const TIME_RE = /(오전|오후|낮|밤|저녁|새벽|아침)?\s*(\d{1,2})(?:\s*:\s*(\d{2}))?\s*(?:(시)(?:\s*(\d{1,2})\s*분|\s*반)?|\s*(am|pm)\b)?/ig;

function pickTime(text) {
    TIME_RE.lastIndex = 0;
    let m;
    while ((m = TIME_RE.exec(text))) {
        const [, ap, hh, mm, si, mm2, ampm] = m;
        if (!si && !ampm && mm == null) continue;           // 숫자만 덩그러니면 시각 아님
        let h = Number(hh), min = Number(mm ?? mm2 ?? (/반$/.test(m[0]) ? 30 : 0));
        if (h > 24 || min > 59) continue;
        const pm = (ampm && ampm.toLowerCase() === 'pm') || ['오후', '저녁'].includes(ap) || (ap === '밤' && h < 12) || (ap === '낮' && h < 6);
        if (pm && h < 12) h += 12;
        if ((ampm && ampm.toLowerCase() === 'am' || ap === '오전' || ap === '새벽') && h === 12) h = 0;
        return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
    }
    return null;
}
const kindAt = (text) => (KIND_RE.find(([, re]) => re.test(text)) || ['오픈'])[0];

//  글 하나에서 다가오는 오픈 일정 한 건. 날짜는 글 올린 날(KST)을 기준으로 해석하고
//  그날보다 이른 날짜(이미 지난 행사 기간 등)는 버린다.
export function extractOpening(post) {
    const text = `${post.title || ''} ${post.snippet || ''}`.replace(/\s+/g, ' ');
    const t0 = tsOf(post); if (t0 == null) return null;
    const postYmd = kstYmd(t0), [py, pm] = postYmd.split('-').map(Number);
    //  '오픈했어요·오픈되었습니다' 처럼 이미 지난 말은 일정이 아니다
    const kws = [...text.matchAll(ANY_KIND)]
        .filter(m => !/^[은는을를이가에도]?\s*(했|되었|됐|하고|잘|못|함께|없|에도|에 함께)/.test(text.slice(m.index + m[0].length, m.index + m[0].length + 8))
                  && !/종료|마감/.test(text.slice(m.index, m.index + m[0].length + 14)))
        .map(m => m.index);
    if (!kws.length) return null;
    const near = i => kws.some(k => Math.abs(k - i) <= 60);
    const cands = [];
    for (const m of text.matchAll(DATE_RE)) {
        const mo = Number(m[1]), d = Number(m[2]);
        const y = mo < pm - 6 ? py + 1 : py;
        const ymd = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        if (Number.isNaN(Date.parse(ymd + 'T00:00:00Z'))) continue;
        cands.push({ i: m.index, end: m.index + m[0].length, ymd });
    }
    for (const m of text.matchAll(REL_RE)) {
        const off = REL_DAYS[m[1]] ?? REL_DAYS[m[1].replace(/\s/g, '')] ?? 0;
        cands.push({ rel: true, i: m.index, end: m.index + m[0].length, ymd: new Date(Date.parse(postYmd + 'T00:00:00Z') + off * DAY).toISOString().slice(0, 10) });
    }
    //  '10.19 - 10.25' 같은 기간의 끝 날짜는 따로 보지 않는다(시작일이 지났으면 이미 연 것)
    const rangeEnd = c => cands.some(o => o !== c && o.end <= c.i && c.i - o.end <= 16 && /[-~–]/.test(text.slice(o.end, c.i)));
    //  마감·출고·발송 날짜는 오픈이 아니다
    const closing = c => /마감|종료|출고|발송|배송|까지/.test(text.slice(Math.max(0, c.i - 12), c.end + 20));
    const ok = cands.filter(c => !rangeEnd(c) && !closing(c) && near(c.i) && ymdNum(c.ymd) >= ymdNum(postYmd) && ymdNum(c.ymd) - ymdNum(postYmd) <= 60)
        .sort((a, b) => (a.rel ? 1 : 0) - (b.rel ? 1 : 0) || a.i - b.i);   // 적힌 날짜가 '내일'보다 확실하다
    if (!ok.length) return null;
    const c = ok[0];
    const after = text.slice(c.end, c.end + 30).replace(/^\s*\(?[월화수목금토일]\)?\s*/, '')
        .replace(/^\s*\(?(mon|tue|wed|thu|fri|sat|sun)[a-z]*\)?[,\s]*/i, '');
    const time = pickTime(after.slice(0, 22));
    const k = kws.reduce((best, i) => Math.abs(i - c.i) < Math.abs(best - c.i) ? i : best, kws[0]);
    const kind = kindAt(text.slice(Math.max(0, k - 2), k + 12));
    const [, mo, d] = c.ymd.split('-').map(Number);
    return { date: c.ymd, time, kind, label: `${mo}/${d}${time ? ' ' + time : ''} ${kind}`, post_id: post.id };
}

//  여러 글에서 오늘~N일 안 오픈만, 브랜드·날짜가 같으면 한 건(시각 있는 쪽)으로
export function upcomingOpenings(posts, comps, { days = POST_DAYS, now = Date.now() } = {}) {
    const today = ymdNum(kstYmd(now));
    const by = new Map();
    (posts || []).forEach(p => {
        const o = extractOpening(p); if (!o) return;
        const n = ymdNum(o.date); if (n < today || n >= today + days) return;
        const name = nameOfPost(p, comps);
        const key = `${p.competitor_id || name}|${o.date}`;
        const prev = by.get(key);
        if (!prev || (!prev.time && o.time)) by.set(key, { ...o, name, competitor_id: p.competitor_id || null, url: p.url, title: p.title });
    });
    return [...by.values()].sort((a, b) => a.date.localeCompare(b.date) || String(a.time || '99').localeCompare(String(b.time || '99')));
}

// ── 조회 불가 핸들 ─────────────────────────────────────
//  수집기(instagram-sync)가 sync_log ig:competitors detail.unreachable 에 남긴 핸들·사유.
//  가장 최근 로그 하나만 본다 — 그날 다시 부르지 않고 이어 적으므로 최신 로그가 곧 지금 상태다.
//  오래된 로그(어제보다 전)는 버린다: 핸들이 빠졌거나 수집이 멈춘 것이라 '조회 불가'라고 단정하지 않는다.
export function unreachableHandles(logs, { now = Date.now() } = {}) {
    const out = new Map();
    const last = (logs || [])[0];
    const d = last && last.detail;
    if (!d || !Array.isArray(d.unreachable)) return out;
    if (d.today && d.today < kstYmd(now - DAY)) return out;
    for (const u of d.unreachable) if (u && u.handle) out.set(String(u.handle), String(u.reason || ''));
    return out;
}

// ── 수집 신선도 ─────────────────────────────────────
//  ig:competitors 최근 로그 1건 + 마지막 성공 1건 → 멈췄는지·며칠째·왜(실패 사유 대표 1개).
//  화면은 '오늘 0건'을 정상처럼 보이지 않게, 멈췄으면 마지막 수집일 기준으로 센다.
export function compSyncHealth(lastLogs, okLogs, o = {}) {
    const last = (lastLogs || [])[0] || null, ok = (okLogs || [])[0] || null;
    const d = (last && last.detail) || {};
    const reasons = (Array.isArray(d.failed) ? d.failed : []).map(f => String((f && f.reason) || '')).filter(Boolean);
    const cnt = {}; reasons.forEach(r => { cnt[r] = (cnt[r] || 0) + 1; });
    const reason = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0] || '';
    const tried = Number(d.tried) || 0, okCount = Number(d.ok) || 0;
    //  마지막 실행이 한 계정이라도 읽었으면(부분 성공) 그날도 수집된 날이다
    const okRow = ok && (ok.result == null || ok.result === 'ok' || Number((ok.detail || {}).ok) > 0) ? ok.run_at : null;
    const lastRunOk = last && (last.result === 'ok' || okCount > 0) ? last.run_at : null;
    const lastOk = [okRow, lastRunOk].filter(Boolean).sort((a, b) => Date.parse(b) - Date.parse(a))[0] || null;   // 둘 중 최신
    //  전건 실패 = 시도했는데 하나도 못 읽음
    const allFail = !!(last && last.result !== 'ok' && okCount === 0 && (tried > 0 || reasons.length > 0));
    return { logErr: !!o.logErr, lastRun: last ? last.run_at : null, lastResult: last ? last.result : null, lastOk,
        reason, failed: reasons.length, tried, okCount, allFail };
}
//  원인 문구 — 사유 원문을 사람이 할 일로 바꾼다
export function compStopCause(reason) {
    const r = String(reason || '');
    if (/#10\b|does not have permission/i.test(r)) return { cause: '메타 앱에서 다른 계정 조회 권한이 빠졌습니다(오류 #10). 우리 계정 수집은 정상입니다.', fix: '메타 개발자 앱 → 앱 검수 → 권한에서 Instagram 비즈니스 계정 조회(business_discovery) 권한 상태를 확인' };
    if (/#190|token|expired|session/i.test(r)) return { cause: '메타 접속 토큰이 만료됐습니다.', fix: '설정 → 인스타 연결에서 다시 연결' };
    if (/#4\b|#17\b|#32\b|limit/i.test(r)) return { cause: '메타 호출 한도에 걸렸습니다. 보통 몇 시간 뒤 자동으로 풀립니다.', fix: '' };
    return { cause: r ? `수집 오류: ${r.slice(0, 80)}` : '최근 수집 기록이 없습니다.', fix: '' };
}
//  stale = 숫자 기준일을 마지막 수집일로 옮겨야 함(이틀 넘게 못 읽었거나, 어제부터 전건 실패).
//  alert = 띠를 띄움 — stale 이거나, 오늘이라도 마지막 실행이 전건 실패면 바로 알린다.
export function compFreshness(h, todayYmd) {
    const allFail = !!(h && h.allFail);
    //  수집 기록 조회 자체가 실패 = 상태 미확인(정상으로 단정 금지)
    if (h && h.logErr) return { stale: false, alert: true, unknown: true, allFail: false, lastDay: '', days: 0, cause: '수집 기록을 읽지 못해 지금 수집이 되는지 확인할 수 없습니다.', fix: '' };
    if (!h || !h.lastOk) { const on = !!(h && h.lastRun); return { stale: on, alert: on, allFail, lastDay: '', days: 0, ...compStopCause(h && h.reason) }; }
    const lastDay = kstYmd(Date.parse(h.lastOk));
    const days = Math.round((Date.parse(`${todayYmd}T00:00:00+09:00`) - Date.parse(`${lastDay}T00:00:00+09:00`)) / DAY);
    const stale = days >= 2 || (days >= 1 && allFail);
    return { stale, alert: stale || allFail, allFail, lastDay, days, ...compStopCause(h.reason) };
}
//  게시물 날짜 묶음 — 기준일(평소 오늘, 멈췄으면 마지막 수집일)에서 며칠 전인지. '이번 주' 같은 뭉뚱그림 대신 실제 구간.
export function compBand(key, refYmd, stale) {
    if (!key) return '날짜 미확인';
    const days = Math.round((Date.parse(`${refYmd}T00:00:00+09:00`) - Date.parse(`${key}T00:00:00+09:00`)) / DAY);
    const md = `${Number(refYmd.slice(5, 7))}/${Number(refYmd.slice(8, 10))}`;
    if (days < 0 && stale) return `${md} 이후`;   // 기준일 뒤에 잡힌 글을 기준일로 묶지 않는다
    if (days <= 0) return stale ? `${md}(마지막 수집일)` : '오늘';
    if (days === 1) return stale ? `${md} 하루 전` : '어제';
    return days <= 6 ? '그 전 7일 안' : '7일보다 전';
}
export function compBandOrder(stale, refYmd) {
    const md = refYmd ? `${Number(refYmd.slice(5, 7))}/${Number(refYmd.slice(8, 10))}` : '';
    return [...(stale ? [`${md} 이후`, `${md}(마지막 수집일)`, `${md} 하루 전`] : ['오늘', '어제']), '그 전 7일 안', '7일보다 전', '날짜 미확인'];
}

//  ⑩ 빈 화면 원인 — 연결 안 됨 / 수집 멈춤 / 조건 때문 / 진짜 없음 을 갈라 문장 하나 + 버튼 하나
//  ctx: { accounts, filtered, filterLabel, fresh, what }
export function compEmpty(ctx = {}) {
    const what = ctx.what || '게시물';
    if (!ctx.accounts) return { kind: 'none-linked', why: '등록된 경쟁사 계정이 없습니다.', act: { label: '핸들 추가', on: 'app.addCompetitor()' } };
    const f = ctx.fresh || {}, chk = ctx.checkFresh !== false;   //  수집 상태가 이 목록 판단에 쓰이는가
    //  성공 수집 기록이 확인될 때만 '정상인데 없음'. 기록 없음·조회 실패 = 미확인
    if (chk && (f.unknown || (!f.stale && !f.lastDay))) return { kind: 'unknown', why: `아직 성공한 수집 기록이 없어 비어 있는 게 맞는지 확인할 수 없습니다(첫 수집 전이거나 상태를 못 읽음).`, act: { label: '수집 상태 다시 확인', on: 'app.retryNews()' } };
    if (chk && f.stale) return { kind: 'stale', why: `수집이 ${f.lastDay ? f.lastDay.slice(5).replace('-', '/') : ''} 이후 멈춰 새 ${what}을 못 읽었습니다.`, act: { label: '수집 상태 다시 확인', on: 'app.retryNews()' } };
    if (ctx.filtered) return { kind: 'filtered', why: `'${ctx.filterLabel || '선택한 조건'}'에 맞는 ${what}이 없습니다.`, act: { label: '조건 풀기', on: ctx.clearOn || "app.setSnsIndustryView('all')" } };
    if (chk && f.allFail) return { kind: 'failed', why: `최근 수집이 실패해 ${what}을 못 읽었을 수 있습니다.`, act: { label: '수집 상태 다시 확인', on: 'app.retryNews()' } };
    return { kind: 'empty', why: `수집은 정상입니다 — 실제로 올라온 ${what}이 없습니다.`, act: null };
}
export function compEmptyHtml(e, esc = s => String(s)) {
    return `<div class="m3-none comp-empty" data-kind="${e.kind}"><p>${esc(e.why)}</p>${e.act ? `<button class="mbtn" onclick="${e.act.on}">${esc(e.act.label)}</button>` : ''}</div>`;
}
