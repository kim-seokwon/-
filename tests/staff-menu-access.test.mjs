import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../main.js', import.meta.url), 'utf8');

test('직원 화면은 사이드·독·런처·도움말·직접 열기를 같은 _viewAllowed 기준으로 거른다', () => {
  assert.match(src, /_sideOk\(view\) \{ return this\._viewAllowed\(view\)/);
  assert.match(src, /MAC_DOCK\.filter\(d => !d\.tool && \(d\.launcher \|\| this\._viewAllowed\(d\.id\)\)\)/);
  assert.match(src, /items = items\.filter\(i => this\._viewAllowed\(i\[0\]\)\)/);
  assert.match(src, /if \(this\.currentUser && !this\._viewAllowed\(viewId\)\)/);
  assert.match(src, /if \(!this\._viewAllowed\(view\)\) \{ this\.showToast\('이 계정으로는 열 수 없는 화면입니다\.'/);
});

test('STAFF view 판정은 menu_access와 숨은 화면 alias를 사용하고 관리자 칸은 막는다', () => {
  assert.match(src, /_viewMenuKey\(view\)/);
  assert.match(src, /sample_maker: 'tech_packs'/);
  assert.match(src, /makers: 'contacts'/);
  assert.match(src, /crm: 'analysis'/);
  assert.match(src, /news: 'sns'/);
  assert.match(src, /role === 'STAFF'[\s\S]*?return this\._canMenu\(this\._viewMenuKey\(view\)\)/);
  assert.match(src, /\['set_org', 'brand_management', 'user_management', 'set_menu', 'feedback'\]\.includes\(view\)/);
});

test('개발용 직원 권한 미리보기는 이름만 직원이 아니라 실제 STAFF와 menu_access를 넣는다', () => {
  assert.match(src, /const previewRole = previewQ\.get\('role'\) \|\| 'MASTER'/);
  assert.match(src, /const previewMenus = previewQ\.has\('menus'\)/);
  assert.match(src, /role: previewRole[\s\S]*?menu_access: previewMenus/);
});

test('관리자 전용 운영상태가 거절된 직원에게 미연동으로 오판하지 않고 관리자 확인을 표시한다', () => {
  assert.match(src, /this\._staffOpsLimited = this\.currentUser\?\.role === 'STAFF' && !!statusRes\.error/);
  assert.match(src, /수집 시각은 관리자 화면에서 확인/);
  assert.match(src, /상세 연동 상태는 관리자 화면에서 확인/);
  assert.match(src, /if \(this\._staffOpsLimited && !c\) return '관리자 확인'/);
});
