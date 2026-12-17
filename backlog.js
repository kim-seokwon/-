// 밀린 일 알림 — 화면과 DB 호출에서 떼어 둔 판정기.
// 저장된 일을 읽어 "무엇을 하면 사라지는지"만 계산한다. 읽음/닫기 상태는 두지 않는다.

export const WEEKLY_MEETING_MARKER = '[system:weekly-meeting]';
export const DEFAULT_MEETING_SCHEDULE = Object.freeze({ weekday: 1, time: '11:00' }); // 월요일

const DAY = 86400000;
const ymd = d => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
const asDay = v => {
    const m = String(v || '').match(/(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
    return m ? `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}` : '';
};
const diff = (a, b) => Math.floor((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / DAY);
const sevRank = { critical: 0, danger: 1, warn: 2, info: 3 };
export const isWeeklyMeetingRoutine = r => String(r?.memo || '').includes(WEEKLY_MEETING_MARKER);

export function meetingSchedule(routines = [], trustedCreatorIds = null) {
    const trusted = trustedCreatorIds == null ? null : new Set([...trustedCreatorIds].filter(Boolean).map(String));
    const r = routines.find(x => x?.active !== false && isWeeklyMeetingRoutine(x)
        && (trusted == null || trusted.has(String(x.creator_user_id || ''))));
    const wd = Number((r?.weekdays || [DEFAULT_MEETING_SCHEDULE.weekday])[0]);
    const tm = String(r?.time_of_day || DEFAULT_MEETING_SCHEDULE.time).slice(0, 5);
    return {
        weekday: Number.isInteger(wd) && wd >= 0 && wd <= 6 ? wd : DEFAULT_MEETING_SCHEDULE.weekday,
        time: /^\d{2}:\d{2}$/.test(tm) ? tm : DEFAULT_MEETING_SCHEDULE.time,
        row: r || null,
    };
}

export function meetingMoment(now = new Date(), schedule = DEFAULT_MEETING_SCHEDULE) {
    const kst = new Date(now.getTime() + 9 * 3600000);
    const day = new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate()));
    const monday = new Date(day); monday.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
    const target = new Date(monday); target.setUTCDate(monday.getUTCDate() + ((Number(schedule.weekday) + 6) % 7));
    const [hh, mm] = String(schedule.time || '11:00').split(':').map(Number);
    target.setUTCHours(hh || 0, mm || 0, 0, 0); // KST 벽시각을 UTC 필드에 담아 비교
    return { week: ymd(monday), target, nowWall: new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate(), kst.getUTCHours(), kst.getUTCMinutes())) };
}

const noteMeta = n => {
    const m = String(n?.body || '').match(/^<!--p (.*?)-->/);
    try { return (m && JSON.parse(m[1])) || {}; } catch (_e) { return {}; }
};
const openCheck = s => String(s || '').split('\n').some(l => /^\s*\[ \]\s+\S/.test(l));
const activeSeason = p => !/완료|종료|보류|shipping|출고완료/i.test(String(p?.status || p?.currentStage || ''));
const closedCs = t => String(t?.status || '') === '완료';
const SYNC_CHANNEL = { cafe24: '카페24', eland: '키디키디', kidikidi: '키디키디', '29cm': '29CM', naver: '스마트스토어', musinsa: '무신사' };
const shortDay = v => {
    const d = asDay(v); return d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}` : '';
};
export function syncHealthCopy(h = {}) {
    const channel = SYNC_CHANNEL[String(h.channel || '').toLowerCase()] || h.mall_label || h.mall_key || '채널';
    const brand = h.brand && String(h.brand).trim() !== String(channel).trim() ? String(h.brand).trim() : '';
    const observed = String(h.failure_reason || '');
    let reason = '';
    if (/FAILED_PASSWORD_EXPIRATION|비밀번호.{0,8}만료/i.test(observed)) reason = '비밀번호 만료';
    else if (/아이디/i.test(observed) && /비밀번호/i.test(observed) && /(불일치|일치하지|거절)/i.test(observed)) reason = '로그인 거절(아이디/비밀번호 불일치 응답)';
    else if ((/(^|[^0-9])#?10([^0-9]|$)/.test(observed) && /(권한|permission)/i.test(observed)) || /app_permission/i.test(observed)) reason = 'Meta 앱 권한 없음(#10)';
    else if (/개인정보.{0,20}(읽기|조회).{0,20}권한|privacy.{0,20}permission/i.test(observed)) reason = '개인정보 읽기 권한 없음';
    const since = shortDay(h.last_sync_at);
    const state = h.status === 'down' ? '수집 끊김' : '수집 지연';
    return {
        title: `${brand ? brand + ' · ' : ''}${channel} 수집을 확인하세요`,
        detail: [reason, since ? `마지막 정상 수집 ${since}` : '', state].filter(Boolean).join(' · '),
    };
}

export function buildBacklog(input = {}) {
    const now = input.now || new Date(), today = input.today || ymd(new Date(now.getTime() + 9 * 3600000));
    const rows = [], add = (kind, id, severity, title, detail, view, extra = {}) => rows.push({ kind, id: `${kind}:${id}`, severity, title, detail, view, ...extra });
    const brands = input.brands || [], brandName = id => brands.find(b => String(b.id) === String(id))?.name || '';
    const seasonLabel = typeof input.seasonLabel === 'function' ? input.seasonLabel : p => p?.name || '시즌';

    // 1~3 촬영일·오픈일·샘플 점검. shootPlan은 화면/텔레그램과 같은 판정기를 쓴 결과다.
    if (input.shootReady !== false) (input.shoot?.missing || []).forEach(s => {
        if (s.noShoot) add('shoot_date', s.id, 'danger', `${s.name} 촬영일을 지정하세요`, '촬영일을 등록하면 사라집니다.', 'notes', { ref: s.id, brandId: s.brand_id, season: true });
        if (s.noOpen) add('open_date', s.id, 'danger', `${s.name} 오픈일을 지정하세요`, '오픈일을 등록하면 사라집니다.', 'notes', { ref: s.id, brandId: s.brand_id, season: true });
    });
    if (input.shootReady !== false) (input.shoot?.upcoming || []).filter(s => Number(s.notReady || 0) > 0 || s.warn).forEach(s =>
        add('sample_check', s.id, s.d <= 1 ? 'critical' : s.d <= 3 ? 'danger' : 'warn', `${s.title} 샘플 상태를 확인하세요`, `${s.stage} · 미도착/수선 ${s.notReady || 0}개`, s.src === 'rem' ? 'reminders' : 'notes', { ref: s.id, source: s.src, seasonId: s.seasonId }));

    // 4~5 시즌 기본 페이지·선택 단계 페이지/체크리스트.
    const notes = input.notes || [], seasons = (input.seasons || []).filter(activeSeason);
    if (input.notesReady !== false) seasons.forEach(p => {
        const mine = notes.filter(n => String(n.product_id || noteMeta(n).proj || '') === String(p.id));
        if (!mine.some(n => noteMeta(n).embed === 'season-home')) add('season_home', p.id, 'warn', `${seasonLabel(p)} 시즌페이지를 만드세요`, '기본 페이지를 만들면 사라집니다.', 'notes', { ref: p.id, brandId: p.brand_id, season: true });
        mine.forEach(n => {
            const m = noteMeta(n), due = asDay(m.due);
            if (!m.step || m.status === '완료' || !openCheck(String(n.body || '').replace(/^<!--p .*?-->\n?/, ''))) return;
            if (due && due < today) add('season_step', n.id, 'danger', `${n.title} 단계가 밀렸습니다`, `${due}까지 · 체크할 일을 끝내면 사라집니다.`, 'notes', { ref: n.id });
        });
    });

    // 6 피드 공백. 수집 실패/계정 미연동은 "게시 안 함"으로 오판하지 않는다.
    if (input.feedLoaded && !input.feedError) {
        const posts = input.posts || [];
        (input.igAccounts || []).filter(a => a.active !== false).forEach(a => {
            const fresh = input.feedFreshByAccount ? input.feedFreshByAccount[String(a.id)] !== false : input.feedFresh !== false;
            if (!fresh) {
                add('sync_health', `instagram-own:${a.id}`, 'critical', `${brandName(a.brand_id) || a.username || '자사 계정'} 인스타 수집을 확인하세요`, '이 계정의 게시물 수집 성공을 확인하지 못했습니다.', 'sns', { roles: ['MASTER'] });
                return;
            }
            const ps = posts.filter(p => String(p.brand_id || '') === String(a.brand_id || '') || (p.account_id && String(p.account_id) === String(a.id)));
            const last = ps.map(p => asDay(p.published_at || p.posted_at || p.created_at)).filter(Boolean).sort().at(-1);
            const days = last ? -diff(last, today) : null;
            if (days == null || days >= 7) {
                const sev = days == null || days >= 28 ? 'critical' : days >= 14 ? 'danger' : 'warn';
                const bn = brandName(a.brand_id) || a.username || '자사 계정';
                add('feed_gap', a.id, sev, `${bn} 새 피드를 게시하세요`, days == null ? '게시 기록이 없습니다.' : `마지막 피드 ${days}일 전 · 새 게시물이 수집되면 사라집니다.`, 'sns', { ref: a.brand_id, brandId: a.brand_id });
            }
        });
    }

    // 8 재고. 마이너스는 즉시, 안전재고/재발주는 주의.
    const inv = input.inventoryCounts || {};
    if (input.inventoryReady !== false) {
        (inv.negative || []).forEach(i => add('inventory_negative', i.id, 'critical', `${i.name || i.sku} 재고가 마이너스입니다`, `현재 ${Number(i.on_hand) || 0}개 · 실사 보정하면 사라집니다.`, 'inventory', { ref: i.id, brandId: i.brand_id }));
        (inv.reorder || []).filter(r => !(Number(r.i?.on_hand) < 0)).forEach(r => add('inventory_reorder', r.i?.id, 'warn', `${r.i?.name || r.i?.sku} 재고를 확인하세요`, r.days == null ? '안전재고 이하' : `${r.days}일 뒤 품절 예상`, 'inventory', { ref: r.i?.id, brandId: r.i?.brand_id }));
    }

    // 9 주간 회의. 설정 시각이 지난 뒤 이번 주 회의록이 없을 때만.
    const sched = input.meetingSchedule || DEFAULT_MEETING_SCHEDULE, mm = meetingMoment(now, sched);
    if (input.notesReady !== false && input.routinesReady !== false && mm.nowWall >= mm.target && !notes.some(n => { const m = noteMeta(n); return m.kind === 'meeting' && m.week === mm.week; }))
        add('weekly_meeting', mm.week, 'danger', '이번 주 회의록을 만드세요', `${['일','월','화','수','목','금','토'][sched.weekday]}요일 ${sched.time} · 만들면 주간 성과와 기본 틀이 채워집니다.`, 'notes', { action: 'meeting' });

    // 10 할 일·메모 체크줄·리마인더.
    if (input.todosReady !== false) (input.todos || []).filter(t => !t.completed && !t.done && asDay(t.due_date || t.due) && asDay(t.due_date || t.due) <= today).forEach(t =>
        add('todo_due', t.id, asDay(t.due_date || t.due) < today ? 'danger' : 'warn', t.text || t.title || '할 일을 끝내세요', `${asDay(t.due_date || t.due)}까지`, 'reminders', { ref: t.id, source: t._backlogSource || t.src || 'rem', assignees: [...(Array.isArray(t.at) ? t.at : []), t.assignee_id, t.assignee].filter(Boolean), brandId: t.brand_id }));

    // 11 고정 루틴의 지난 회차.
    if (input.routinesReady !== false) (input.routineRows || []).filter(r => !r.done && r.date && r.date < today && !isWeeklyMeetingRoutine(r.routine)).forEach(r =>
        add('routine_due', `${r.routine?.id || r.id}:${r.date}`, 'danger', `${r.title} 루틴이 밀렸습니다`, `${r.date} 회차 · 완료하면 사라집니다.`, 'calendar', { ref: r.routine?.id, date: r.date, assignees: r.routine?.assignee_ids || [], brandId: r.routine?.brand_id }));

    // 12 열린 CS. 다음 처리일이 없고 접수 후 하루가 지났거나, 처리일이 지났다.
    if (input.csReady !== false) (input.cs || []).filter(t => !closedCs(t)).forEach(t => {
        const next = asDay(t.next_action_on), opened = asDay(t.occurred_on || t.created_at);
        const noNext = !next && opened && diff(today, opened) >= 1;
        if (noNext || (next && next < today)) add('cs_due', t.id, 'danger', `${t.kind || 'CS'} 다음 처리를 정하세요`, next ? `다음 처리일 ${next} 지남` : '접수 후 하루가 지났지만 다음 처리일이 없습니다.', 'cs', { ref: t.id, assignees: [t.assignee_id || t.assigned_to].filter(Boolean), brandId: t.brand_id });
    });

    // 14 생산처 작업: 납기 미정/지연/완료수량 미기록.
    if (input.vendorsReady !== false) (input.vendors || []).flatMap(v => (v.jobs || []).map(j => ({ ...j, vendor: v.name }))).filter(j => j.status !== 'done').forEach(j => {
        const due = asDay(j.due_date || j.ship_date), qty = j.completed_qty ?? j.done_qty ?? j.qty_done;
        if (!due) add('vendor_due', j.id, 'warn', `${j.title || j.name || j.vendor} 납기일을 지정하세요`, '납기일을 넣으면 사라집니다.', 'vendors', { ref: j.vendor_id || j.id, assignees: [j.assignee_id || j.assigned_to].filter(Boolean), brandId: j.brand_id });
        else if (due < today) add('vendor_due', j.id, 'danger', `${j.title || j.name || j.vendor} 납기가 지났습니다`, `${due} · 완료 처리하면 사라집니다.`, 'vendors', { ref: j.vendor_id || j.id, assignees: [j.assignee_id || j.assigned_to].filter(Boolean), brandId: j.brand_id });
        else if (qty == null && /완료|출고/i.test(String(j.progress || j.stage || ''))) add('vendor_qty', j.id, 'warn', `${j.title || j.name} 완료수량을 적으세요`, '완료수량을 기록하면 사라집니다.', 'vendors', { ref: j.vendor_id || j.id, assignees: [j.assignee_id || j.assigned_to].filter(Boolean), brandId: j.brand_id });
    });

    // 15 주문/인스타 수집. 기존 닫을 수 있는 띠와 별개로 일이 정상화될 때만 사라진다.
    if (input.channelReady !== false) (input.channelHealth || []).filter(h => h.status !== 'ok').forEach(h => {
        const copy = syncHealthCopy(h);
        add('sync_health', h.mall_key || h.id, h.status === 'down' ? 'critical' : 'warn', copy.title, copy.detail, 'integrations');
    });
    if (input.feedLoaded && input.feedError)
        add('sync_health', 'instagram-own', 'critical', '자사 인스타 수집을 확인하세요', '수집 상태를 확인할 수 없거나 최근 성공 기록이 없습니다.', 'sns', { roles: ['MASTER'] });
    Object.entries(input.sourceErrors || {}).filter(([, bad]) => bad).forEach(([source]) =>
        add('alert_check', source, 'warn', `${source} 알림 자료를 확인하세요`, '자료를 불러오지 못해 밀린 일을 판정하지 않았습니다.', 'home', { roles: ['MASTER'] }));

    const mine = new Set([input.viewer?.company_id, input.viewer?.id, input.viewer?.name, String(input.viewer?.email || '').split('@')[0]].filter(Boolean).map(String));
    const master = input.viewer?.role === 'MASTER';
    const allowed = new Set((input.allowedBrandIds || []).map(String));
    return rows.filter(r => {
        if (r.roles?.length && !r.roles.includes(input.viewer?.role)) return false;
        if ((r.assignees || []).length) {
            if (!(r.assignees || []).map(String).some(x => mine.has(x))) return false;
            if (r.brandId && !master && !allowed.has(String(r.brandId))) return false;
            return true;
        }
        if (r.brandId && !master) return allowed.has(String(r.brandId));
        return true; // 담당자·브랜드가 없으면 전원
    }).sort((a, b) => (sevRank[a.severity] ?? 9) - (sevRank[b.severity] ?? 9) || a.title.localeCompare(b.title, 'ko'));
}
