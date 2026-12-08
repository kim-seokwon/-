//  bhas 버킷 비공개 전환 — DB 의 옛 공개 URL 을 그릴 때 서명 URL 로 바꾼다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

globalThis.location ??= { origin: 'https://app.test' };
globalThis.SUPABASE_URL = 'https://p.supabase.co';
const src = fs.readFileSync(new URL('../main.js', import.meta.url), 'utf8');
const method = (name) => {
    const re = new RegExp(`\\n    (async )?${name}\\(`);
    const m = re.exec(src); assert.ok(m, `${name} 를 main.js 에서 못 찾음`);
    const a = m.index + 1, eol = src.indexOf('\n', a), first = src.slice(a, eol);
    const oneLine = first.trimEnd().endsWith('}') && first.split('{').length === first.split('}').length;
    const b = oneLine ? eol : src.indexOf('\n    }\n', a) + 6;
    return eval('(' + src.slice(a, b).trim().replace(new RegExp(`^(async )?${name}\\(`), (_, as) => `${as || ''}function ${name}(`) + ')');
};
const B = 'https://p.supabase.co/storage/v1/object/public/bhas/';
const PUB = B + 'photos/p1/1_a.jpg';
const SIGNED = p => `https://p.supabase.co/storage/v1/object/sign/bhas/${p}?token=t`;
const el = (tagName, attr, v) => ({ tagName, a: { [attr]: v }, getAttribute(k) { return this.a[k] ?? null; }, setAttribute(k, x) { this.a[k] = x; } });
const mk = (opt = {}) => {
    const log = { sign: [], renders: 0, modal: [], toast: [] };
    const t = { requestRender() { log.renders++; }, currentUser: { id: 'u1' }, showToast: m => log.toast.push(m), _vesc: String };
    t.supabase = { storage: { from: bucket => ({ createSignedUrls: async (paths, ttl) => {
        log.sign.push({ bucket, paths, ttl });
        return opt.fail ? { data: null, error: { message: 'x' } } : { data: paths.map(p => ({ path: p, signedUrl: SIGNED(p) })), error: null };
    } }) } };
    for (const f of ['_safeFileUrl', '_isOfs', '_ofsUrl', '_ofsReset', '_ofsFlush', '_fileUrlNow', '_bhasPath', '_bhasSwap', '_bhasHold', 'openSignedFile', 'showFileModal']) t[f] = method(f);
    return { t, log };
};
const flush = t => { clearTimeout(t._ofsT); return t._ofsFlush(); };
const dom = (els, box) => { globalThis.document = { querySelectorAll: () => els, getElementById: () => box || null }; };

test('우리 bhas 공개 주소만 경로로 읽는다', () => {
    const { t } = mk();
    assert.equal(t._bhasPath(PUB), 'photos/p1/1_a.jpg');
    assert.equal(t._bhasPath(PUB + '?v=1'), 'photos/p1/1_a.jpg');
    for (const v of ['https://other.supabase.co/storage/v1/object/public/bhas/a.png', B.replace('/bhas/', '/org_files/') + 'a.png', B + '%2e%2e/a', 'data:image/png;base64,AA', '', null]) assert.equal(t._bhasPath(v), '', String(v));
});

const HOLD = /^data:image\/svg\+xml.*#bhas=/;
const said = u => decodeURIComponent(u.split('#')[0]);

test('처음엔 안내 그림 → 서명되면 img·링크 주소만 바꾸고 화면은 다시 그리지 않는다', async () => {
    const { t, log } = mk();
    const first = t._safeFileUrl(PUB);
    assert.match(first, HOLD); assert.ok(said(first).includes('불러오는 중'));
    assert.ok(!first.startsWith('https:'));
    const img = el('IMG', 'src', first), a = el('A', 'href', first), other = el('IMG', 'src', 'https://cdn.test/x.png');
    dom([img, a, other]);
    await flush(t);
    assert.deepEqual(log.sign, [{ bucket: 'bhas', paths: ['photos/p1/1_a.jpg'], ttl: 3600 }]);
    assert.equal(img.a.src, SIGNED('photos/p1/1_a.jpg'));
    assert.equal(a.a.href, SIGNED('photos/p1/1_a.jpg'));
    assert.equal(other.a.src, 'https://cdn.test/x.png');
    assert.equal(t._safeFileUrl(PUB), SIGNED('photos/p1/1_a.jpg'));
    assert.equal(log.renders, 0);
    assert.deepEqual(log.toast, []);
});

test('서명 실패면 닫힌다 — 공개 주소를 어디에도 내지 않고 안내, 요청 반복 없음', async () => {
    const { t, log } = mk({ fail: true });
    const img = el('IMG', 'src', t._safeFileUrl(PUB)); dom([img]);
    await flush(t);
    for (const u of [img.a.src, t._safeFileUrl(PUB)]) { assert.match(u, HOLD); assert.ok(said(u).includes('열 수 없습니다')); }
    assert.equal(await t._fileUrlNow(PUB), '');
    assert.deepEqual(log.toast, ['파일 1개를 열 수 없습니다']);
    assert.equal(log.sign.length, 1);
});

test('내려받기·링크 복사용 주소는 기다려서 서명 주소를 준다', async () => {
    dom([]);
    const { t } = mk();
    assert.equal(await t._fileUrlNow(PUB), SIGNED('photos/p1/1_a.jpg'));
});

test('미리보기 창은 서명 뒤에만 열린다 · 실패면 열지 않고 안내', async () => {
    for (const fail of [false, true]) {
        const box = { innerHTML: '', style: {}, querySelectorAll: () => [] };
        dom([], box);
        const { t, log } = mk({ fail });
        t.showFileModal(PUB, '사진');
        assert.equal(box.innerHTML, '');
        for (let i = 0; i < 20 && !box.innerHTML; i++) await new Promise(r => setTimeout(r, 1));
        if (fail) { assert.equal(box.innerHTML, ''); assert.ok(log.toast.some(m => m.includes('열 권한'))); }
        else assert.ok(box.innerHTML.includes(`<img src="${SIGNED('photos/p1/1_a.jpg')}"`));
    }
});

test('새 창 링크는 서명을 기다렸다가 보낸다 · 실패면 창을 닫는다', async () => {
    for (const fail of [false, true]) {
        dom([]);
        const w = { opener: 1, location: { href: '' }, closed: false, close() { this.closed = true; } };
        const opened = [];
        globalThis.window = { open: (...a) => { opened.push(a); return w; } };
        const { t } = mk({ fail });
        const job = t.openSignedFile(PUB);
        assert.equal(w.location.href, '');          // 서명 전에는 아무 주소도 열지 않는다
        await job;
        assert.deepEqual(opened, [['', '_blank']]);
        assert.equal(w.opener, null);
        assert.equal(w.location.href, fail ? '' : SIGNED('photos/p1/1_a.jpg'));
        assert.equal(w.closed, fail);
    }
});

test('시즌 상세 문서 링크는 서명 파일이면 공개 주소를 href 에 두지 않는다', () => {
    assert.ok(src.includes('data-file="${this._vesc(doc.url)}" onclick="app.openSignedFile(this.dataset.file); return false;"'));
});

test('메모 저장 원문은 그대로 — 화면용 주소를 저장하는 곳이 없다', async () => {
    dom([]);
    const { t } = mk();
    const body = `앞 글\n![](${PUB})\n뒤 글`, before = body;
    t._safeFileUrl(PUB); await flush(t); t._safeFileUrl(PUB);
    assert.equal(body, before);
    //  저장 경로(insert·update·upsert)에 _safeFileUrl·_bhasHold·서명 결과를 넣는 줄이 없어야 한다
    const bad = src.split('\n').filter(l => /\.(insert|update|upsert)\(/.test(l) && /_safeFileUrl|_bhasHold|_fileUrlNow|_ofsUrl|signedUrl/.test(l));
    assert.deepEqual(bad, []);
});

test('ofs 와 bhas 가 섞이면 버킷을 나눠 서명하고 ofs 만 다시 그린다', async () => {
    dom([]);
    const { t, log } = mk();
    t._safeFileUrl(PUB); t._safeFileUrl('ofs:org/00000000-0000-4000-8000-000000002179/a.pdf');
    await flush(t);
    assert.deepEqual(log.sign.map(x => x.bucket).sort(), ['bhas', 'org_files']);
    assert.equal(log.renders, 1);
});

test('로그아웃 뒤 늦게 온 서명은 화면에 꽂지 않는다', async () => {
    const { t } = mk();
    const first = t._safeFileUrl(PUB), img = el('IMG', 'src', first); dom([img]);
    const job = flush(t); t._ofsReset(); await job;
    assert.equal(img.a.src, first);
});
