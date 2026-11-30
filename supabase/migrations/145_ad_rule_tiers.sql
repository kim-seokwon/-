--  145 광고 판정 4단계 · 토비 보류 (2026-11-30 사장님)
--   "무조건 링크클릭으로 하고 1-1-1 세 브랜드 모두다 하루 15000원으로 이틀 테스트하고.
--    테스트값에서 500원 미만40% 증액 501~700원 20%증액 / 701~1,000원 일단 유지 / 1,000이상 중단
--    자동끄기기준은 오늘 기준 6천원 소진 시 팔로우당 2,000원이상일때." · "토비는 보류 상태"
--   up_big_max 이하 = +up_big_pct% · up_max 이하 = +up_pct% · stop_over 이하 = 유지 · 넘으면 중단.
--   재실행 안전. 되돌리기: supabase/rollbacks/145_ad_rule_tiers.down.sql
alter table public.ad_report_rules add column if not exists up_big_max integer;
alter table public.ad_report_rules add column if not exists up_big_pct integer not null default 40;
alter table public.ad_report_rules add column if not exists up_pct integer not null default 20;
alter table public.ad_report_rules add column if not exists on_hold boolean not null default false;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'ad_report_rules_up_big_chk') then
    alter table public.ad_report_rules add constraint ad_report_rules_up_big_chk check (up_big_max is null or up_big_max < up_max);
  end if;
end $$;
update public.ad_report_rules r
   set test_daily_budget = 15000, min_days = 2, min_spend = 15000,
       up_big_max = 499, up_max = 700, stop_over = 999, up_big_pct = 40, up_pct = 20,
       on_hold = (b.name = '토비'), updated_by = '145 사장님 11-30', updated_at = now()
  from public.brands b
 where b.id = r.brand_id and b.name in ('하이헤이호', '로하이스튜디오', '토비');
