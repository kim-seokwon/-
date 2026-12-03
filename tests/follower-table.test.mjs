import test from 'node:test';
import assert from 'node:assert/strict';
import { followerTable } from '../followerGrowth.js';

const snaps = [
    { competitor_id: 'a', snap_date: '2026-11-26', followers: 1000 }, { competitor_id: 'a', snap_date: '2026-12-03', followers: 1100 },
    { competitor_id: 'b', snap_date: '2026-12-01', followers: 500 },
];
test('기간 증가 = 시작·기준일 기록 둘 다 있을 때만', () => {
    const r = followerTable({ accounts: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], snapshots: snaps, days: 7, end: '2026-12-03' });
    assert.deepEqual([r[0].delta, Math.round(r[0].pct)], [100, 10]);
    assert.equal(r[1].delta, null); assert.equal(r[1].pct, null);
});
test('기준일 기록이 없으면 그 전 가장 가까운 기록을 현재로, 기준일 표시', () => {
    const r = followerTable({ accounts: [{ id: 'b', name: 'B' }], snapshots: snaps, end: '2026-12-03' });
    assert.equal(r[0].followers, 500); assert.equal(r[0].asOf, '2026-12-01');
});
test('기록 없는 계정 = 팔로워 null(0 으로 채우지 않음), 비활성 제외', () => {
    const r = followerTable({ accounts: [{ id: 'z', name: 'Z' }, { id: 'a', active: false }], snapshots: snaps, end: '2026-12-03' });
    assert.equal(r.length, 1); assert.equal(r[0].followers, null);
});

test('followers null 은 0명이 아니라 기록 없음으로 본다', () => {
    const rows = followerTable({ accounts: [{ id: 'a', label: 'A' }], snapshots: [
        { competitor_id: 'a', snap_date: '2026-11-26', followers: 1000 },
        { competitor_id: 'a', snap_date: '2026-12-03', followers: null }], end: '2026-12-03' });
    assert.equal(rows[0].delta, null); assert.equal(rows[0].pct, null); assert.equal(rows[0].followers, 1000); assert.equal(rows[0].asOf, '2026-11-26');
});
