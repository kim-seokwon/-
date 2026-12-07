//  SNS '게시물기록·리뷰·언급' 목록이 비었을 때 — 왜 비었는지(원인)와 할 일(행동)을 말한다.
//  반환 모양은 compEmpty 와 같다 → compEmptyHtml 로 그대로 그린다.
const md = ymd => ymd ? `${Number(String(ymd).slice(5, 7))}/${Number(String(ymd).slice(8, 10))}` : '';
const KST = 9 * 36e5;
export const kstDayOf = iso => { const t = Date.parse(iso || ''); return Number.isNaN(t) ? '' : new Date(t + KST).toISOString().slice(0, 10); };
//  행들에서 가장 최근 수집일(created_at 우선, 없으면 게시일)
export function lastCollected(rows) {
    let best = '';
    (rows || []).forEach(r => { const d = kstDayOf(r && (r.created_at || r.published_at)); if (d > best) best = d; });
    return best;
}
export function ownPostEmpty(ctx = {}) {
    const tab = ctx.tab === 'review' ? 'review' : 'own';
    const what = tab === 'review' ? '리뷰·언급' : '게시물';
    if (!ctx.loaded) return { kind: 'loading', why: `${what}을 불러오는 중입니다.`, act: null };
    if (ctx.err) return { kind: 'failed', why: `${what}을 불러오지 못했습니다 — 0건이 아니라 읽기에 실패한 것입니다.`, act: { label: '다시 불러오기', on: 'app.loadSnsPosts(true)' } };
    const total = Number(ctx.total) || 0, last = md(ctx.lastDay);
    if (total > 0) return { kind: 'filtered', why: `'${ctx.filterLabel || '선택한 조건'}'에 맞는 ${what}이 없습니다(전체 ${total}건${last ? ` · 마지막 수집 ${last}` : ''}).`, act: { label: '조건 풀기', on: "app.clearTblFilters('sns_posts')" } };
    if (tab === 'own' && !ctx.accounts) return { kind: 'none-linked', why: '연결된 자사 인스타 계정이 없어 수집할 게시물이 없습니다.', act: { label: '연동에서 계정 연결', on: "app.switchView('integrations')" } };
    return { kind: 'never', why: `저장된 ${what}이 0건입니다 — 수집이 아직 한 번도 저장되지 않았거나 수집이 멈춘 상태입니다. 조회 실패는 아닙니다.`, act: { label: '다시 불러오기', on: 'app.loadSnsPosts(true)' } };
}
