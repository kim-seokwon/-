// G — 홈 모바일 순서 · 화면 이동 시 요약 팝업 닫기
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const src = fs.readFileSync(new URL('../main.js', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../style.css', import.meta.url), 'utf8');

test('모바일(≤768)에서만 미처리 주문·CS 가 월 실적 위', () => {
  const i = css.indexOf('G(12-07)'); assert.ok(i > 0);
  const block = css.slice(i);
  assert.match(block, /@media screen and \(max-width:768px\)\{[\s\S]*home-sales-left\{display:contents\}[\s\S]*home-orders-head\{order:-2\}[\s\S]*home-orders-block\{order:-1/);
});

test('switchView 는 열린 요약 팝업을 먼저 닫는다', () => {
  assert.match(src, /switchView\(viewId\) \{\n\s*this\._closePop\?\.\(\);/);
});

test('_pop: 닫기 함수가 팝업과 문서 리스너를 정리한다', () => {
  const a = src.indexOf('\n    _pop(evt, key, reg) {'), b = src.indexOf('\n    }\n', a);
  const listeners = new Set(); let removed = 0;
  const x = {};
  const el = { style: {}, offsetWidth: 10, offsetHeight: 10, remove: () => removed++, contains: () => false, querySelector: () => x };
  const document = { getElementById: () => null, createElement: () => el, body: { appendChild() {} }, addEventListener: n => listeners.add(n), removeEventListener: n => listeners.delete(n) };
  const T = new Function('document', 'window', 'setTimeout', 'return class T {' + src.slice(a, b + 6) + '}')(document, { innerWidth: 400, innerHeight: 800 }, f => f());
  const t = new T();
  t._pop({ stopPropagation() {}, clientX: 1, clientY: 1 }, 'k', { k: { title: 't', rows: '' } });
  assert.equal(listeners.size, 2);
  t._closePop();
  assert.equal(removed, 1); assert.equal(listeners.size, 0); assert.equal(t._closePop, null);
});
