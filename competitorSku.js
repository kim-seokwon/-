// 경쟁사 자사몰 상품(SKU) — 마케팅 > 경쟁 브랜드 > '자사몰 상품' 탭의 순수 함수.
//  자료: competitor_sku (맥의 오픈스큐 매일 수집이 하루 한 번 갈아 넣음). 화면은 읽기만.
export const SKU_CATS = ['아우터', '이너', '바지', '스커트', '원피스·우주복', '세트', '모자', '잡화', '미분류', '이름없음'];
export const UNKNOWN = '미확인';

//  출시 시즌 정렬: 26FW > 26SS > 25FW … , 미확인은 맨 뒤
export function launchRank(l) {
    const m = /^(\d{2})(SS|FW)$/.exec(l || '');
    return m ? Number(m[1]) * 2 + (m[2] === 'FW' ? 1 : 0) : -1;
}
export const launchOf = r => r.launch || UNKNOWN;
export const sortLaunches = ls => [...new Set(ls)].sort((a, b) => launchRank(b) - launchRank(a));

export function filterSku(rows, f = {}) {
    const q = String(f.q || '').trim().toLowerCase();
    return rows.filter(r => (!f.shop || r.shop === f.shop) && (!f.cat || r.category === f.cat)
        && (!f.launch || (Array.isArray(f.launch) ? f.launch.includes(launchOf(r)) : launchOf(r) === f.launch)) && (!f.fresh || r.is_new)
        && (!q || String(r.name || '').toLowerCase().includes(q)));
}

const KEY = {
    shop: r => r.shop || '', name: r => r.name || '', category: r => SKU_CATS.indexOf(r.category),
    launch: r => launchRank(r.launch), price: r => r.price ?? -1, first_seen: r => r.first_seen || '',
};
export function sortSku(rows, col = 'launch', dir = 'desc') {
    const k = KEY[col] || KEY.launch, s = dir === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
        const x = k(a), y = k(b);
        const c = typeof x === 'number' ? x - y : String(x).localeCompare(String(y), 'ko');
        return c ? c * s : String(a.first_seen || '').localeCompare(String(b.first_seen || '')) * -1;
    });
}

export function countBy(rows, f) {
    const m = new Map();
    rows.forEach(r => { const k = f(r); m.set(k, (m.get(k) || 0) + 1); });
    return m;
}

//  출시 시즌 × 품목 표 — 행: 시즌(최근순), 열: 자료가 있는 품목만
export function pivotSku(rows) {
    const launches = sortLaunches(rows.map(launchOf));
    const cats = SKU_CATS.filter(c => rows.some(r => r.category === c));
    const cell = countBy(rows, r => `${launchOf(r)}|${r.category}`);
    return { launches, cats, n: (l, c) => cell.get(`${l}|${c}`) || 0 };
}
