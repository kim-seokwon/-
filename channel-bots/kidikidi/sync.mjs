// ============================================================
//  키디키디(E·LAND 파트너오피스) 주문 수집 봇
//  로그인(ID/PW + TOTP 자체생성) → 세션쿠키 → 내부 주문 API 호출 → Supabase 저장
//
//  E·LAND 파트너오피스는 내부 JSON API를 씀 (역추적 확인):
//    GET https://po.elandbo.co.kr/o/order/lookup/orders?fromSearchDate=..&toSearchDate=..&orderCodes=1010,..&size=100&page=1
//  → 화면 스크래핑 없이 이 API를 세션쿠키로 호출하면 주문이 JSON으로 옴.
//
//  환경변수(GitHub Actions Secrets / .env):
//    ELAND_ID, ELAND_PW           : 파트너오피스 로그인
//    ELAND_TOTP_SECRET            : OTP 재등록 시 나오는 "설정 키"(base32). 봇이 이걸로 6자리 자체생성.
//    SUPABASE_URL, SUPABASE_SERVICE_KEY
// ============================================================
import { chromium } from 'playwright';
import { authenticator } from 'otplib';
import { createClient } from '@supabase/supabase-js';
import { groupElandLines, splitRows } from './lines.mjs';

const {
  ELAND_ID, ELAND_PW, ELAND_TOTP_SECRET,
  SUPABASE_URL, SUPABASE_SERVICE_KEY,
} = process.env;

// 자격증명 미설정이면 조용히 skip(성공 종료) — GitHub Secrets 넣으면 자동 작동
if (!ELAND_ID || !ELAND_PW || !ELAND_TOTP_SECRET || !SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  console.log('[kidikidi] 자격증명(Secrets) 미설정 — 수집 건너뜀. (ELAND_ID/PW/TOTP_SECRET, SUPABASE_* 설정 시 자동 시작)');
  process.exit(0);
}

const BASE = process.env.ELAND_BASE || 'https://po.elandbo.co.kr';   // 시험용 모의 서버만 덮어씀
const MALL_KEY = 'kidikidi';
// 주문상태 코드: 신규~배송준비 (역추적한 orderCodes). 필요시 조정.
const ORDER_CODES = '1010,1020,1030,1040,1050,1060';

const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });

function ymd(d) { return d.toISOString().slice(0, 10); }

// 1) 로그인 → 세션쿠키가 담긴 Playwright context 반환
//    로그인 페이지 셀렉터는 실제 DOM에서 확정함(2026-07):
//    #userId, #pwd, a#login(로그인하기) → TOTP: #otp_num, a#otp_certify(인증하기)
async function login(browser) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  //  실패 원인을 '판정'할 수 있게 남긴다(2026-10-22): 로그인 POST 응답의 loginResultCode·메시지,
  //  그리고 사이트가 띄우는 alert/confirm 문구. Playwright 는 대화상자를 조용히 닫아 원인이 사라졌었다.
  //  비번·OTP 값은 찍지 않는다(응답 JSON 의 코드/메시지만).
  const seen = { results: [], dialogs: [] };
  page.on('dialog', async d => {
    seen.dialogs.push(`${d.type()}: ${d.message().slice(0, 200)}`);
    console.log(`[kidikidi] 대화상자 ${d.type()}: ${d.message().slice(0, 200)}`);
    //  기본은 누르지 않는다(상태를 바꾸는 confirm). 사장님 승인 후 ELAND_EXTEND=1 로 돌린 1회만
    //  '계정 연장 요청' confirm 에 [확인] — 문구에 '연장'이 있을 때만, 다른 대화상자는 그대로 닫는다.
    if (process.env.ELAND_EXTEND === '1' && d.type() === 'confirm' && /연장/.test(d.message())) {
      console.log('[kidikidi] 연장 요청 confirm → [확인] (ELAND_EXTEND=1)');
      await d.accept().catch(() => {});
      return;
    }
    await d.dismiss().catch(() => {});
  });
  page.on('response', async res => {
    //  OTP 인증은 GET /s/auth/otp/cert/api — 그 응답의 loginResultCode(예: FAILED_PASSWORD_EXPIRATION)가 최종 판정이라 같이 잡는다(12-11)
    const path = new URL(res.url()).pathname, m = res.request().method();
    if (!((m === 'POST' && /\/(login|otp|[^/]*certif)/i.test(path)) || (m === 'GET' && /\/otp\/cert/i.test(path)))) return;
    try {
      const j = await res.json();
      const d = j && j.data || {};
      const r = { url: new URL(res.url()).pathname, http: res.status(), resultCode: j.resultCode, loginResultCode: d.loginResultCode,
        message: String(d.loginResultMessage || j.resultMessage || '').slice(0, 200) };
      seen.results.push(r);
      console.log('[kidikidi] 로그인 응답', JSON.stringify(r));
    } catch {}
  });
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });

  await page.fill('#userId', ELAND_ID);
  await page.fill('#pwd', ELAND_PW);
  await page.click('a#login');

  // 2차 인증: TOTP 6자리 — 설정키로 자체 생성 (문자/이메일 OTP 아님)
  //   로그인 후 OTP 입력창(#otp_num)이 노출되면 채우고 '인증하기' 클릭
  await page.waitForSelector('#otp_num', { state: 'visible', timeout: 15000 }).catch(() => {});
  if (await page.locator('#otp_num').isVisible().catch(() => false)) {
    console.log('[kidikidi] 1단계(아이디·비번) 통과 → OTP 입력');
    const code = authenticator.generate(ELAND_TOTP_SECRET);
    await page.fill('#otp_num', code);
    await page.click('a#otp_certify');
  } else {
    console.log('[kidikidi] OTP 입력창 없음(바로 통과했거나 1단계에서 막힘 — 아래 응답코드로 판정)');
  }
  // 로그인 완료 대기: /main 진입 or 네트워크 안정
  await page.waitForURL(/\/main/, { timeout: 20000 }).catch(() => {});
  await page.waitForLoadState('networkidle').catch(() => {});
  if (/\/login/.test(page.url())) {
    const last = seen.results.map(r => r.loginResultCode || r.resultCode).filter(Boolean).pop() || '응답코드 못 잡음';
    console.error(`[kidikidi] 판정: ${verdict(last)} (코드 ${last})`);
    throw new Error(`로그인 실패(여전히 /login) — ${last}`);
  }
  return { ctx, page };
}

//  E·LAND login.common.js 의 loginResultCode → 사람 말(2026-10-22 사이트 JS 에서 확인)
function verdict(code) {
  return ({
    FAILED_PASSWORD_MISMATCH: '비밀번호 틀림 → ELAND_PW 갱신',
    FAILED_MULTI_PASSWORD_MISMATCH: '비번 여러 번 틀려 본인인증 필요 → 사장님이 사이트에서 본인인증 후 ELAND_PW 갱신',
    FAILED_PASSWORD_EXPIRATION: '비밀번호 만료 → 사이트에서 새 비번으로 바꾼 뒤 ELAND_PW 갱신',
    FAILED_PASSWORD_RESET: '비밀번호 초기화됨 → 사이트에서 새 비번 설정 후 ELAND_PW 갱신',
    FAILED_FIRST_LOGIN: '최초 로그인 정보입력 필요 → 사이트에서 비번·정보 저장 후 ELAND_PW 갱신',
    FAILED_EXPIRATION_PERIOD: '계정 사용기간 만료 → 사이트에서 연장 승인요청(이랜드 승인 대기)',
    FAILED_NOT_USED: '계정 사용중지 → 이랜드 담당 MD에 재활성 요청',
    FAILED_NOT_AUTHORIZED: '권한 없음 → 이랜드 담당 MD에 권한 요청',
    FAILED_OTP_UNREGISTERED_ACCOUNT: 'OTP 미등록 → 사이트에서 OTP 재등록 후 설정키를 ELAND_TOTP_SECRET 에',
    FAILED_OTP_RESPONSE_ERROR: 'OTP 서버 응답 오류 → 잠시 뒤 재시도',
    FAILED_OTP_ETC: 'OTP 오류(코드 틀림 가능) → OTP 재등록 후 ELAND_TOTP_SECRET 갱신',
  })[code] || '알 수 없음 → 로그의 대화상자 문구 확인';
}

// 2) 내부 주문 API 호출 (세션쿠키 자동 포함)
//    실제 UI가 200 주는 요청을 그대로 재현(파라미터 누락 시 503). d=on 필수.
function orderUrl(fromDate, toDate, pageNo) {
  const p = new URLSearchParams({
    d: 'on',
    fromSearchDate: fromDate, toSearchDate: toDate,
    ordPsnInfoCondition: 'cellphone', receiverInfoCondition: 'name',
    ordMediaKcodes: '10,20,30,40,50,60,70',
    orderCodes: ORDER_CODES,
    cancelCodes: '2010,2020,2030',
    takebackCodes: '3010,3020,3030,3040,3045,3050,3060',
    exchangeCodes: '4010,4020,4030,4040,4050,4045',
    selStandardCategory1: '', selStandardCategory2: '',
    selStandardCategory3: '', selStandardCategory4: '', standardCategoryNo: '',
    page: String(pageNo), searchOrderStatus: 'true', size: '200', _: String(Date.now()),
  });
  return `${BASE}/o/order/lookup/orders?${p.toString()}`;
}

// 한 날짜창의 모든 페이지 수집 (200줄씩 페이지네이션)
async function fetchWindow(page, fromDate, toDate) {
  const acc = [];
  for (let pageNo = 1; pageNo <= 100; pageNo++) {
    const res = await page.request.get(orderUrl(fromDate, toDate, pageNo), {
      headers: { 'Accept': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    });
    if (!res.ok()) throw new Error(`주문 API 실패 ${res.status()}: ${(await res.text()).slice(0, 300)}`);
    const body = await res.json();
    if (body && String(body.resultCode) === '400') throw new Error(`세션 만료(${body.resultMessage}). 재로그인 필요`);
    const list = extractList(body);
    acc.push(...list);
    if (list.length < 200) break;   // 마지막 페이지
    await page.waitForTimeout(400);  // 연타 방지(E·LAND 봇감지)
  }
  return acc;
}

// 전체 기간을 90일 창으로 청킹 + 각 창 페이지네이션. 창별 배열로 돌려준다(groupElandLines 가 창 겹침을 판정).
async function fetchOrders(page, fromDate, toDate) {
  const CHUNK = 89 * 864e5;
  const startMs = new Date(fromDate).getTime(), endMs = new Date(toDate).getTime();
  const wins = [];
  for (let ws = startMs; ws <= endMs; ws += CHUNK + 864e5) {
    const we = Math.min(ws + CHUNK, endMs);
    wins.push(await fetchWindow(page, ymd(new Date(ws)), ymd(new Date(we))));
  }
  return wins;
}

// envelope 안에서 주문 배열 추출 (성공 응답 구조는 첫 실주문에서 최종 확정)
function extractList(body) {
  if (Array.isArray(body)) return body;
  const data = body?.data ?? body?.result ?? body?.resultData ?? body;
  for (const k of ['content', 'list', 'orders', 'items', 'rows', 'resultList']) {
    if (Array.isArray(data?.[k])) return data[k];
  }
  // envelope 바로 아래에서도 탐색
  for (const k of Object.keys(body || {})) {
    if (Array.isArray(body[k])) return body[k];
  }
  return [];
}

// 3) 응답 → channel_orders 매핑 — 실 응답 필드명 확정(2026-07, 실주문 50건 실측)
//    성공 응답: { resultCode:"200", resultMessage:"success", data:{ list:[ {ordNo, ordPsnName, ...} ] } }
//    주의: 목록 API엔 수령인/주소/연락처가 없음(상세조회 필요) → 우선 null. raw에 전체 보존.
function parseTs(v) {
  if (!v) return null;
  const s = String(v);
  // 'YYYY-MM-DD HH:mm:ss' → ISO. 'YYYYMMDDHHmmss' → 분해. 그 외 null.
  if (/^\d{4}-\d\d-\d\d/.test(s)) return s.replace(' ', 'T');
  const m = s.match(/^(\d{4})(\d\d)(\d\d)(\d\d)?(\d\d)?(\d\d)?$/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}T${m[4] || '00'}:${m[5] || '00'}:${m[6] || '00'}`;
  return null;
}
//  g = groupElandLines 결과 한 건. raw = 첫 줄 필드 그대로 + items[](전 줄). pay_amount = 줄 금액 합.
function mapOrder(g) {
  const o = g.raw;
  return {
    channel: 'eland',
    mall_key: MALL_KEY,
    order_id: String(o.ordNo),
    order_date: parseTs(o.ordTs),
    buyer_name: o.ordPsnName ?? null,
    receiver_name: null,      // 목록엔 마스킹/부재 → 배송관리 상세 API에서 채움(TODO)
    receiver_phone: null,
    receiver_address: null,
    pay_amount: g.pay_amount,
    channel_status: o.ordChangeScode != null ? String(o.ordChangeScode) : null,
    status: 'new',            // 새 주문에만 쓴다. 이미 있는 주문은 splitRows 가 status 를 빼고 갱신(처리한 상태를 new 로 덮지 않음)
    raw: o,
  };
}

// 0) kidikidi 몰 레지스트리 보장 — mall_key는 malls FK라 먼저 존재해야 upsert 됨.
//    어느 브랜드 몰인지는 코드가 짐작하지 않는다(테넌트) — 없으면 브랜드 없이 만들고 설정 > 몰 연동에서 잇는다.
async function ensureMall() {
  const { data: existing, error: selErr } = await db.from('malls').select('mall_key').eq('mall_key', MALL_KEY).maybeSingle();
  if (selErr) throw selErr;   // 조회 실패를 '없음'으로 보고 upsert 하면 있던 몰의 브랜드 연결을 지운다
  if (existing) return;
  const { error } = await db.from('malls').upsert({
    mall_key: MALL_KEY, label: '키디키디', channel: 'eland',
    brand_id: null, active: true, connected: true,
  }, { onConflict: 'mall_key' });
  if (error) console.warn('[kidikidi] malls 등록 경고:', error.message);
  else console.warn('[kidikidi] malls 등록: kidikidi → 브랜드 미연결(설정 > 몰 연동에서 연결)');
}

// 수취인성 필드 탐지용 — 목록엔 없고 상세에만 있는 이름/연락처/주소 키를 찾는다.
const PII_KEY = /recv|receiv|addr|zip|post|tel|phone|hp$|hpNo|cell|mobile|수취|수령|주소|연락|우편/i;

// GitHub Actions 로그에 실제 고객정보가 남지 않도록 값은 마스킹해서만 출력한다.
function maskValue(v) {
  const s = String(v ?? '');
  if (!s) return '';
  return s.length <= 2 ? '*'.repeat(s.length) : s.slice(0, 1) + '*'.repeat(Math.min(s.length - 1, 8));
}

// 응답 JSON을 깊이 순회하며 수취인성 키의 (경로, 마스킹값) 목록을 뽑는다.
function findPiiKeys(node, path = '', out = [], depth = 0) {
  if (out.length >= 40 || depth > 6 || node == null) return out;
  if (Array.isArray(node)) {
    if (node.length) findPiiKeys(node[0], `${path}[0]`, out, depth + 1);
    return out;
  }
  if (typeof node !== 'object') return out;
  for (const [k, v] of Object.entries(node)) {
    const p = path ? `${path}.${k}` : k;
    if (v !== null && typeof v === 'object') findPiiKeys(v, p, out, depth + 1);
    else if (PII_KEY.test(k) && v != null && String(v) !== '') out.push(`${p}=${maskValue(v)}`);
  }
  return out;
}

// 진단: 로그인 후 배송/송장 + 수취인 상세 API 캡처
//   목적1) 송장등록 API 역추적
//   목적2) 목록 API엔 없는 수취인(이름·연락처·주소)을 주는 상세 API 확정 → mapOrder() 채우기
//   한 번의 수동 실행으로 끝나도록, 지나가는 JSON 응답을 전부 훑어 수취인 필드를 가진 엔드포인트를 찾는다.
async function diag() {
  const browser = await chromium.launch({ headless: true });
  try {
    const { ctx, page } = await login(browser);
    const seen = new Set();
    const apiHits = new Map();   // "METHOD path" → { status, pii[], top[] }
    ctx.on('request', r => { const u = r.url(); if (/\/o\/|\/api\/|ajax|json|deliv|invoice|송장|ship/i.test(u)) seen.add(`${r.method()} ${u.split('?')[0]}`); });
    // 실제 응답 본문까지 열어봐야 수취인 보유 여부를 알 수 있다.
    ctx.on('response', async (res) => {
      try {
        const url = res.url();
        if (!/\/o\/|\/api\//i.test(url)) return;
        if (!/json/i.test(res.headers()['content-type'] || '')) return;
        const key = `${res.request().method()} ${url.split('?')[0]}`;
        if (apiHits.has(key)) return;
        const body = await res.json().catch(() => null);
        if (!body) return;
        apiHits.set(key, { status: res.status(), pii: findPiiKeys(body), top: Object.keys(body).slice(0, 12) });
      } catch { /* 응답 본문 못 읽는 건 무시 */ }
    });
    console.log('[diag] 로그인 완료, url=', page.url());
    // 메인 진입 후 메뉴 링크 덤프
    await page.goto(`${BASE}/main`, { waitUntil: 'networkidle' }).catch(() => {});
    await page.waitForTimeout(1500);
    const links = await page.evaluate(() => [...document.querySelectorAll('a')]
      .map(a => ({ t: (a.innerText || '').trim().slice(0, 20), href: a.getAttribute('href') || '' }))
      .filter(x => x.t && /배송|발송|출고|송장|운송장|주문|deliv|invoice|order/i.test(x.t + x.href)));
    console.log('[diag] 배송/주문 메뉴 링크:', JSON.stringify(links.slice(0, 40)));
    // 메뉴가 href="#"(JS onclick)이므로 텍스트로 클릭해서 들어감. 배송/출고 관련 메뉴 순회.
    for (const label of ['주문배송관리', '배송관리', '출고배송관리', '주문조회']) {
      try {
        const el = page.getByText(label, { exact: true }).first();
        if (await el.isVisible().catch(() => false)) {
          await el.click({ timeout: 4000 }).catch(() => {});
          await page.waitForTimeout(2500);
          console.log(`[diag] 클릭 "${label}" → url=${page.url()}`);
        }
      } catch (e) { /* skip */ }
    }
    // 출고배송관리 페이지의 JS에서 송장/발송 관련 API 경로 문자열 추출
    const jsHits = await page.evaluate(() => {
      const html = document.documentElement.outerHTML;
      const m = html.match(/\/o\/[a-zA-Z0-9_\/.-]*(deliv|invoice|송장|ship|send|출고|발송|regist|save)[a-zA-Z0-9_\/.-]*/gi) || [];
      return [...new Set(m)].slice(0, 30);
    }).catch(() => []);
    console.log('[diag] 페이지 내 송장/발송 API 경로 후보:', JSON.stringify(jsHits));
    console.log('[diag] 캡처된 API 엔드포인트:\n' + [...seen].join('\n'));
    // 최근 주문 1건의 전체 필드(배송/송장 필드 확인). 30일이면 0건일 수 있어 400일로 본다.
    const to = new Date(), from = new Date(Date.now() - 400 * 864e5);
    const JSON_HDR = { 'Accept': 'application/json', 'X-Requested-With': 'XMLHttpRequest' };
    const res = await page.request.get(orderUrl(ymd(from), ymd(to), 1), { headers: JSON_HDR });
    const body = await res.json().catch(() => ({}));
    const first = (extractList(body) || [])[0];
    console.log('[diag] 주문객체 필드:', first ? JSON.stringify(Object.keys(first)) : '(주문없음)');
    if (first) console.log('[diag] 주문객체 샘플(마스킹):', JSON.stringify(findPiiKeys(first)));

    // 수취인 상세 API 후보 직접 프로브 — page.request는 context 'response' 이벤트를 안 태우므로 여기서 직접 판정
    if (first?.ordNo) {
      const ordNo = String(first.ordNo);
      const candidates = [
        `/o/order/lookup/order/${ordNo}`,
        `/o/order/lookup/orders/${ordNo}`,
        `/o/order/lookup/orders/detail?d=on&ordNo=${ordNo}`,
        `/o/order/lookup/orderDetail?d=on&ordNo=${ordNo}`,
        `/o/order/lookup/order/detail?d=on&ordNo=${ordNo}`,
        `/o/order/lookup/orderReceiver?d=on&ordNo=${ordNo}`,
        `/o/order/deliv/orders?d=on&ordNo=${ordNo}`,
        `/o/order/deliv/order/${ordNo}`,
      ];
      for (const path of candidates) {
        try {
          const r = await page.request.get(`${BASE}${path}`, { headers: JSON_HDR });
          const ct = r.headers()['content-type'] || '';
          if (!/json/i.test(ct)) { console.log(`[diag] probe ${r.status()} (non-json) ${path}`); continue; }
          const b = await r.json().catch(() => null);
          const pii = b ? findPiiKeys(b) : [];
          console.log(`[diag] probe ${r.status()} ${path} → top=${JSON.stringify(Object.keys(b || {}).slice(0, 10))} 수취인후보=${JSON.stringify(pii)}`);
        } catch (e) { console.log(`[diag] probe ERR ${path}: ${e.message}`); }
        await page.waitForTimeout(300);
      }

      // UI에서 실제 상세를 열어 진짜 상세 XHR을 잡는다(프로브가 다 빗나갈 때의 정공법)
      const opened = await page.evaluate((no) => {
        const hit = [...document.querySelectorAll('a,button,td,tr')]
          .find(el => (el.getAttribute?.('onclick') || '') .includes(no) || (el.innerText || '').trim() === no);
        if (!hit) return false;
        hit.click();
        return true;
      }, ordNo).catch(() => false);
      console.log(`[diag] 주문 ${ordNo} 상세 열기 ${opened ? '시도함' : '대상 못찾음'}`);
      if (opened) await page.waitForTimeout(3000);
    }

    // 캡처된 JSON 응답 중 수취인 필드를 가진 엔드포인트 = 우리가 찾던 상세 API
    const withPii = [...apiHits.entries()].filter(([, v]) => v.pii.length);
    console.log('[diag] ★ 수취인 필드 보유 엔드포인트:', withPii.length
      ? '\n' + withPii.map(([k, v]) => `  ${k} [${v.status}] ${JSON.stringify(v.pii)}`).join('\n')
      : '(없음 — UI 상세 진입 실패했을 가능성. 위 probe 결과 확인)');
    console.log('[diag] 캡처된 JSON 엔드포인트 전체:', '\n' + [...apiHits.entries()].map(([k, v]) => `  ${k} [${v.status}] top=${JSON.stringify(v.top)}`).join('\n'));
  } finally { await browser.close(); }
}

async function run() {
  if (process.env.DIAG === '1') return diag();
  // 조회 기간: 기본 400일(전체 이력 확보). 정기 실행은 upsert 멱등이라 재조회 안전.
  //  수동 입력(lookback_days)은 숫자 1~800 만 — 빈 값·이상한 값은 400(예약 실행은 늘 빈 값)
  const lb = Number(process.env.LOOKBACK_DAYS);
  const LOOKBACK = Number.isInteger(lb) && lb >= 1 && lb <= 800 ? lb : 400;
  const to = new Date();
  const from = new Date(Date.now() - LOOKBACK * 864e5);
  const browser = await chromium.launch({ headless: true });
  try {
    if (process.env.DRY !== '1') await ensureMall();   // 미리보기는 아무것도 안 쓴다
    const { page } = await login(browser);
    const wins = await fetchOrders(page, ymd(from), ymd(to));  // 창별 줄 배열
    //  주문번호로 묶되 줄은 raw.items[] 에 전부 남긴다(104 상품별 판매가 줄마다 나눔). 중복 키 규칙은 lines.mjs.
    const groups = groupElandLines(wins);
    const lineN = wins.reduce((s, w) => s + w.length, 0);
    const multi = groups.filter(g => g.raw.items.length > 1);
    const byMode = groups.reduce((m, g) => (m[g.dedupe] = (m[g.dedupe] || 0) + 1, m), {});
    console.log(`[kidikidi] 주문 라인 ${lineN} → 주문 ${groups.length}건 · 여러 줄 주문 ${multi.length} · 중복키 ${JSON.stringify(byMode)}`);
    const rows = groups.map(mapOrder);
    if (process.env.DRY === '1') {
      //  미리보기: 저장 없이 월별 주문 수·여러 줄 주문 수·여러 줄 주문의 둘째 줄 이후 금액(지금 #unknown 에서 상품으로 옮겨갈 몫)
      const m = {};
      for (const g of groups) {
        const ym = String(parseTs(g.raw.ordTs) || '').slice(0, 7) || '(날짜없음)';
        const r = m[ym] || (m[ym] = { orders: 0, multi: 0, moved: 0 });
        r.orders++;
        if (g.raw.items.length > 1) { r.multi++; r.moved += g.pay_amount - g.raw.items[0].sellAmount; }
      }
      console.log('[kidikidi] DRY 월별', JSON.stringify(m));
      return 0;
    }
    if (rows.length) {
      //  이미 있는 주문 = 수집 칸만 갱신, 새 주문 = 전체 행(status new). 유니크 제약 (mall_key, order_id).
      const existing = [];
      for (let i = 0; i < rows.length; i += 200) {
        const { data, error } = await db.from('channel_orders').select('order_id')
          .eq('mall_key', MALL_KEY).in('order_id', rows.slice(i, i + 200).map(r => r.order_id));
        if (error) throw error;   // 조회 실패를 '없음'으로 보면 처리한 주문을 new 로 덮는다
        existing.push(...data.map(d => d.order_id));
      }
      const { fresh, update } = splitRows(rows, existing);
      if (fresh.length) {
        const { error } = await db.from('channel_orders').insert(fresh);
        if (error) throw error;
      }
      if (update.length) {
        const { error } = await db.from('channel_orders').upsert(update, { onConflict: 'mall_key,order_id', ignoreDuplicates: false });
        if (error) throw error;
      }
      console.log(`[kidikidi] Supabase 저장 완료 새 ${fresh.length}건 · 갱신 ${update.length}건`);
    }
    return rows.length;
  } finally {
    await browser.close();
  }
}

//  sync_log — 연동관리·주문 수집 알림(orderAlerts.js)이 '<mall_key>:pull_orders' 성공/실패를 본다. 진단(DIAG)은 수집이 아니라 안 남긴다.
async function logSync(result, detail) {
  if (process.env.DIAG === '1' || process.env.DRY === '1') return;   // 미리보기는 수집 성공이 아니다
  const { error } = await db.from('sync_log').insert([{ channel: 'eland', type: `${MALL_KEY}:pull_orders`, result, detail }]);
  if (error) console.warn('[kidikidi] sync_log 기록 실패:', error.message);
}
const errDetail = e => ({ error: String(e?.message || e).replace(/[0-9]{4,}/g, '****').slice(0, 300) });

run().then(n => logSync('ok', { stored: n || 0 }))
  .catch(async e => { console.error('[kidikidi] 실패:', e); await logSync('error', errDetail(e)).catch(() => {}); process.exit(1); });
