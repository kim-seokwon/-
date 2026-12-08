//  직원이 입력한 값·검색어·서버 오류문이 HTML/스크립트로 실행되지 않고 글자로 보인다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../main.js', import.meta.url), 'utf8');
const method = name => {
    const m = src.match(new RegExp(`\\n    (?:async )?${name}\\([\\s\\S]*?(?=\\n    (?://|/\\*|[A-Za-z_$][\\w$]*\\s*\\(|async |static |get |[A-Z_]+ =))`));
    assert.ok(m, `${name} 를 찾지 못함`);
    return m[0].trimEnd();
};
const line = name => src.split('\n').find(l => l.startsWith(`    ${name}(`));
const build = (names, globals = {}) => new Function(...Object.keys(globals),
    `return new (class { ${line('_vesc')}\n${line('_jsq')}\n${line('_msgHTML')}\n${names.map(method).join('\n')} })();`)(...Object.values(globals));

const BAD = '<img src=x onerror=alert(1)>';
//  살아 있는 태그가 하나도 없어야 한다(우리가 쓰는 태그 목록 밖)
const alive = html => (html.match(/<(img|script|svg|iframe|object|a)\b[^>]*>/gi) || []);

test('알림: 서버 오류문의 태그는 글자로, <b>·<br> 는 그대로', () => {
    const made = [];
    const document = {
        getElementById: () => ({ appendChild: el => made.push(el) }),
        createElement: () => ({ classList: { add() {}, remove() {} }, remove() {} }),
    };
    const app = build(['showToast'], { document, window: {}, setTimeout: () => 0 });
    app.showToast('저장 실패: ' + BAD);
    app.showToast('<b>3건</b> 저장<br>완료');
    assert.deepEqual(alive(made[0].innerHTML), []);
    assert.match(made[0].innerHTML, /&lt;img src=x onerror=alert\(1\)>/);
    assert.match(made[1].innerHTML, /<b>3건<\/b> 저장<br>완료/);
});

test('확인창: 메모 제목·확인창 제목의 태그는 글자로', () => {
    const box = { style: {} };
    const document = { getElementById: id => id === 'global-modal-container' ? box : {} };
    const app = build(['showConfirm'], { document });
    app.showConfirm(`"${BAD}" 메모를 삭제할까요?\n되돌릴 수 없습니다`, BAD);
    assert.deepEqual(alive(box.innerHTML), []);
    assert.match(box.innerHTML, /메모를 삭제할까요\?<br>되돌릴 수 없습니다/);
});

test('이미 이스케이프한 값은 두 번 바뀌지 않는다', () => {
    const app = build([]);
    assert.equal(app._msgHTML(`<b>${app._vesc('A&B <x>')}</b>`), '<b>A&amp;B &lt;x&gt;</b>');
    assert.equal(app._msgHTML('<b onmouseover=alert(1)>x</b>'), '&lt;b onmouseover=alert(1)>x</b>');
});

test('onclick 문자열: 따옴표로 빠져나오지 못하고 원래 값이 그대로 전달된다', () => {
    const app = build([]);
    const decode = s => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    for (const v of ["');alert(1);//", "a\\');alert(1);//", '"><img src=x onerror=alert(1)>', "Men's 폴더", '&#39;);alert(1)//']) {
        const attr = app._jsq(v);
        assert.ok(!/["<>]/.test(attr), attr);
        const got = []; new Function('f', 'alert', `f('${decode(attr)}')`)(x => got.push(x), () => assert.fail('실행됨'));
        assert.deepEqual(got, [v]);
    }
});

test('통합검색: 검색어·상품명·할 일·문서명이 글자로, 결과 클릭은 그대로', () => {
    const start = src.indexOf("const kindColor = { '시즌'");
    const end = src.indexOf('let debounce = null;', start);
    const resultsEl = { innerHTML: '', querySelectorAll: () => [] };
    const app = build(['runGlobalSearch']);
    app._brandName = () => '브랜드' + BAD;
    app._visibleProducts = () => [{ id: 'p"1', name: 'zz' + BAD, todos: [{ text: 'zz' + BAD }], documents: [{ name: 'zz' + BAD }], memos: [{ text: 'zz' + BAD }] }];
    const render = new Function('resultsEl', 'hint', 'close', `${src.slice(start, end)}; return renderResults;`).bind(app)(resultsEl, '', () => {});
    render('zz');
    assert.deepEqual(alive(resultsEl.innerHTML), []);
    assert.match(resultsEl.innerHTML, /4건/);
    assert.match(resultsEl.innerHTML, /data-pid="p&quot;1"/);
    render('<img src=y onerror=alert(2)>');
    assert.deepEqual(alive(resultsEl.innerHTML), []);
    assert.match(resultsEl.innerHTML, /검색 결과가 없습니다/);
});

test('링크 주소: javascript:·data: 는 # 으로, 보통 주소는 그대로', () => {
    const app = new Function(`return new (class { ${line('_vesc')}\n${line('_href')} })();`)();
    for (const v of ['javascript:alert(1)', ' JavaScript:alert(1)', 'java\tscript:alert(1)', '\u0001javascript:alert(1)', 'data:text/html,<script>1</script>', 'vbscript:x']) assert.equal(app._href(v), '#', v);
    assert.equal(app._href('https://a.kr/?q=1&b="2"'), 'https://a.kr/?q=1&amp;b=&quot;2&quot;');
    for (const v of ['www.a.kr', 'mailto:a@b.kr', 'tel:010-0000-0000', '']) assert.equal(app._href(v), v);
});

//  화면 글자(textContent) = 태그를 걷어 내고 엔티티를 "한 번만" 푼 것. 두 번 이스케이프하면 &lt; 가 남아 원문과 달라진다
const text = html => html.replace(/<[^>]*>/g, '').replace(/&(lt|gt|quot|#39|amp);/g, (_, e) => ({ lt: '<', gt: '>', quot: '"', '#39': "'", amp: '&' })[e]);
const attr = (html, name) => [...html.matchAll(new RegExp(`${name}="([^"]*)"`, 'g'))].map(m => text(m[1]));

test('카페24 몰 선택칸·연동창: 몰 이름·몰아이디·식별자가 원문 글자 그대로', () => {
    const label = `</div><img src=x onerror=alert(1)> A&B &lt;`, mid = '<svg onload=alert(2)>', key = `k"><img src=x onerror=alert(3)>`;
    const box = { style: {}, querySelectorAll: () => [] };
    const app = build(['_mallOptions', 'showCafe24Modal'], { document: { getElementById: id => id === 'global-modal-container' ? box : null } });
    app.malls = [{ mall_key: key, label, cafe24_mall_id: mid, connected: true }];
    app._brandOptions = () => ''; app._oauthUrl = () => 'https://x/f?mall=KEY';
    const opts = app._mallOptions(key);
    app.showCafe24Modal();
    for (const html of [opts, box.innerHTML]) assert.deepEqual(alive(html), []);
    assert.equal(text(opts.match(/ selected>([\s\S]*?)<\/option>/)[1]), label);
    assert.ok(attr(opts, 'value').includes(key));
    assert.ok(text(box.innerHTML).includes(`${label} ${mid}.cafe24.com`));
    assert.deepEqual(attr(box.innerHTML, 'data-key'), [key]);
});

test('작업지시서 인쇄: 스타일명·품번·색상명·비고·참고메모·포인트 글자가 원문 그대로(두 번 이스케이프 없음)', async () => {
    const { buildTechPackPrintHTML, defaultSampleConfig } = await import('../sampleMaker.js');
    const raw = k => `${k} <img src=x onerror=alert(1)> A&B "q" 'z'`;
    const html = buildTechPackPrintHTML({
        ...defaultSampleConfig('tee'), styleName: raw('스타일'), styleNo: raw('품번'), note: raw('비고'),
        color: { name: raw('색'), hex: '#112233' },
        references: [{ id: 'r1', dataUrl: 'data:image/png;base64,AAAA', note: raw('참고') }],
        points: [{ id: 'p1', fx: 10, fy: 10, label: raw('점') }],
    }, null).replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, '');
    assert.deepEqual((html.match(/<img\b[^>]*onerror[^>]*>/gi) || []), []);
    const shown = text(html);
    for (const k of ['스타일', '품번', '비고', '색', '참고', '점']) assert.ok(shown.includes(raw(k)), k);
    assert.ok(!/&amp;(amp|lt|gt|quot|#39);/.test(html), '두 번 이스케이프');
});
