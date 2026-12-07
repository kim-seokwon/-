//  주문표 날짜 거르기 → 서버 조회 경계 — 화면 날짜는 한국 날짜라 한국 시각 하루 경계로 자른다.
//  f = tblFilt.orders.order_date 의 ['@range', 시작, 끝, 이름]. 기간이 아니면 null.
export function orderRangeOf(f) {
    return f && f[0] === '@range' && (f[1] || f[2]) ? [f[1] || '', f[2] || ''] : null;
}
export function orderRangeBounds(rng) {
    if (!rng) return null;
    return { gte: rng[0] ? `${rng[0]}T00:00:00+09:00` : null, lte: rng[1] ? `${rng[1]}T23:59:59.999+09:00` : null };
}
