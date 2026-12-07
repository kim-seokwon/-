import test from 'node:test'; import assert from 'node:assert/strict';
import { orderRangeOf, orderRangeBounds } from '../orderRange.js';
test('기간 아니면 null', () => { assert.equal(orderRangeOf(undefined), null); assert.equal(orderRangeOf(['a', 'b']), null); assert.equal(orderRangeOf(['@range', '', '', '이름']), null); });
test('하루(어제)는 한국 0시~23:59:59.999', () => {
    const b = orderRangeBounds(orderRangeOf(['@range', '2026-12-06', '2026-12-06', '어제']));
    assert.equal(b.gte, '2026-12-06T00:00:00+09:00'); assert.equal(b.lte, '2026-12-06T23:59:59.999+09:00');
    // 한국 12/06 00:30 = UTC 12/05 15:30 → 범위 안, 한국 12/07 00:00 → 밖
    const t = s => new Date(s).getTime();
    assert.ok(t('2026-12-05T15:30:00Z') >= t(b.gte) && t('2026-12-05T15:30:00Z') <= t(b.lte));
    assert.ok(t('2026-12-06T15:00:00Z') > t(b.lte));
});
test('한쪽만 있으면 한쪽 경계만', () => { const b = orderRangeBounds(orderRangeOf(['@range', '2026-12-01', '', '처음~'])); assert.ok(b.gte); assert.equal(b.lte, null); });
