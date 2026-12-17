import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildBacklog } from '../backlog.js';

const src = fs.readFileSync(new URL('../main.js', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../style.css', import.meta.url), 'utf8');

test('홈 매출·주문수는 취소·반품 잔존 결제를 포함한 paid 일집계를 우선한다', () => {
  assert.match(src, /const paidDaily = this\.salesAggData\?\.daily \|\| \[\]/);
  assert.match(src, /hasPaidDaily \? monthPaid\.paid/);
  assert.match(src, /const monthOrdersCnt = hasPaidDaily \? monthPaid\.count/);
});

test('재고 경고는 마이너스만 있으면 재발주가 아니라 실사 먼저라고 쓴다', () => {
  assert.match(src, /c\.reorder === reNeg \? '실사 먼저'/);
  assert.match(src, /buy\.length \? `재발주/);
});

test('촬영 누락 링크는 시즌 미지정 제품 필터로 바로 간다', () => {
  assert.match(src, /openSeasonItems\('NONE'\)/);
  assert.match(src, /해당 \$\{sp\.orphanItems\}개 보기/);
});

test('CS 목록은 담당·다음 처리일을 표 필터와 정렬에 넣는다', () => {
  assert.match(src, /\['assignee', '담당'\], \['next_action_on', '다음 처리일'\]/);
  assert.match(src, /assignee: csAssigneeLabel/);
  assert.match(src, /next_action_on: t\.next_action_on \|\| '미정'/);
});

test('재무 일집계는 로딩·실패·정상 빈 상태를 구분한다', () => {
  assert.match(src, /this\._finError = rows === null/);
  assert.match(src, /재무 일집계를 불러오는 중입니다/);
  assert.match(src, /재무 일집계를 불러오지 못했습니다/);
  assert.doesNotMatch(src, /불러오는 중이거나 서버 084 없음/);
});

test('모바일 생산 현황에도 공용 열 정렬·필터 도구가 보인다', () => {
  assert.match(src, /_mobileTblTools\('venjobs', tableCols\)/);
  assert.match(css, /@media\(max-width:900px\)[\s\S]*\.mobile-tbl-tools\{display:flex/);
});

test('같은 이름의 시즌 알림은 화면의 구분 라벨을 쓴다', () => {
  const rows = buildBacklog({
    now: new Date('2026-12-17T02:00:00Z'), today: '2026-12-17', notesReady: true,
    seasons: [{ id: 'a', name: '26FW', status: '진행중' }, { id: 'b', name: '26FW', status: '진행중' }],
    notes: [], seasonLabel: p => `${p.name} · ${p.id === 'a' ? '로하이' : '토비'}`,
  }).filter(r => r.kind === 'season_home');
  assert.deepEqual(rows.map(r => r.title), ['26FW · 로하이 시즌페이지를 만드세요', '26FW · 토비 시즌페이지를 만드세요']);
});
