//  할 일 검색 — 화면 없이 계산만 하는 순수 함수. 제목·메모·목록·출처·꼬리표·담당 이름 어디에든 검색어가 있으면 남긴다.
//  공백으로 나눈 낱말은 모두 들어 있어야(AND) 한다. 대소문자 무시.
export function remMatch(x, q) {
    const words = String(q || '').normalize('NFC').toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return true;
    const hay = [x.title, x.memo, x.list, x.from, x.project, x.atName, ...(x.tags || []).map(t => '#' + t)]
        .filter(Boolean).join('\n').normalize('NFC').toLowerCase();
    return words.every(w => hay.includes(w));
}
export const remFilter = (items, q) => String(q || '').trim() ? items.filter(x => remMatch(x, q)) : items;
