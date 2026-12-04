// 촬영 안전장치 알림 — 규칙은 저장소 뿌리 shootCheck.js(화면 홈 '촬영 점검'과 같은 판정).
//  12-03 사장님: "수요일 촬영 잡았는데 샘플이 안 나와 촬영 못함 — 촬영일·오픈일 등록 안 되어 있으면 알림, 촬영 며칠 전 체크리스트"
//  GitHub Actions(shoot-alert.yml)가 매일 09:10 KST 에 돌린다. DB 에 쓰지 않는다(읽기만).
//  보내는 날: D-3 이내 샘플 미도착(③) · 촬영 D-7/D-3/D-1 당일(②) · 월요일엔 촬영일·오픈일 누락 요약(①). 그 밖엔 안 보낸다.
//  기본은 드라이런 — 보낼 글만 찍는다. --send 를 줘야 실제로 보낸다.
import { pathToFileURL } from 'node:url';
import { shootPlan, isShootTitle, shootFromNote, shootFromReminder, toYmd, isTestSeason, alertLines } from '../../shootCheck.js';
import { needOrg } from './ad-stop-alert.mjs';

export const kstToday = (now = Date.now()) => new Date(now + 9 * 3600e3).toISOString().slice(0, 10);

export async function load({ url, key, orgId, fetch: f = globalThis.fetch }) {
    const org = `org_id=eq.${needOrg(orgId)}`;
    async function rest(path) {
        const r = await f(`${url}/rest/v1/${path}`, { headers: { apikey: key } });
        if (!r.ok) throw new Error(`${path.split('?')[0]} → ${r.status} ${(await r.text()).slice(0, 120)}`);
        return r.json();
    }
    //  촬영 메모는 제목에 '촬영' — 서버에서 먼저 좁힌다(본문 메타는 받아서 판정)
    const [notes, rems, items, seasons] = await Promise.all([
        rest(`notes?select=id,title,body,product_id&${org}&title=ilike.*촬영*`),
        rest(`reminders?select=id,title,due_date,done,product_id&${org}&title=ilike.*촬영*&done=is.false`),
        rest(`product_items?select=id,name,status,product_id,open_date&${org}`),
        rest(`products?select=id,name,deadline&${org}`),
    ]);
    return { notes, rems, items, seasons };
}

export function evaluate({ notes, rems, items, seasons }, now = Date.now()) {
    const today = kstToday(now);
    const sp = shootPlan({
        shoots: [...notes.filter(n => isShootTitle(n.title)).map(shootFromNote), ...rems.filter(r => isShootTitle(r.title)).map(shootFromReminder)],
        items, seasons: seasons.filter(p => !isTestSeason(p)), today, toYmd,
    });
    const monday = new Date(today + 'T00:00:00Z').getUTCDay() === 1;
    return { today, sp, text: alertLines(sp, { monday }) };
}

export async function run({ url, key, orgId, botToken, chatId, dryRun = true, fetch: f = globalThis.fetch, now = Date.now(), log = console }) {
    const res = evaluate(await load({ url, key, orgId, fetch: f }), now);
    const sum = `${res.today} · 7일 안 촬영 ${res.sp.upcoming.length} · 연기판단 ${res.sp.warnN} · 누락 시즌 ${res.sp.missing.length} · 시즌없는 제품 ${res.sp.orphanItems}`;
    log.log(sum);
    if (!res.text) { log.log('보낼 알림 없음'); return { ...res, sent: false }; }
    if (dryRun) { log.log(`\n보낼 글(드라이런 — 안 보냄, 보내려면 --send):\n${res.text}`); return { ...res, sent: false }; }
    let r;
    try {
        r = await f(`https://api.telegram.org/bot${botToken}/sendMessage`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: chatId, text: res.text, disable_web_page_preview: true }),
        });
    } catch (e) { throw new Error(`텔레그램 연결 실패 ${String(e?.message || e).replace(/bot[^/\s]+/g, 'bot***')}`); }
    if (!r.ok) throw new Error(`텔레그램 전송 실패 ${r.status}`);
    log.log(`보냈습니다\n${res.text}`);
    return { ...res, sent: true };
}

async function main() {
    const { SUPABASE_URL, SUPABASE_SERVICE_KEY, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, ORG_ID } = process.env;
    const dryRun = !process.argv.includes('--send');
    const need = dryRun ? { SUPABASE_URL, SUPABASE_SERVICE_KEY, ORG_ID } : { SUPABASE_URL, SUPABASE_SERVICE_KEY, ORG_ID, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID };
    for (const [k, v] of Object.entries(need)) if (!v) { console.error(`빠진 값: ${k}`); process.exit(1); }
    await run({ url: SUPABASE_URL, key: SUPABASE_SERVICE_KEY, orgId: ORG_ID, botToken: TELEGRAM_BOT_TOKEN, chatId: TELEGRAM_CHAT_ID, dryRun });
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) await main().catch(e => { console.error('[shoot-alert] 실패:', e.message); process.exit(1); });
