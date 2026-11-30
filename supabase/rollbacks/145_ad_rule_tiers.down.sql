--  145 되돌리기: 판정선 값을 105 시드 당시(11-30 직전 실측)로, 새 칸 삭제
update public.ad_report_rules r set test_daily_budget = v.budget, min_spend = v.budget, up_max = v.up_max, stop_over = v.stop_over, updated_by = '145 down', updated_at = now()
  from public.brands b join (values ('하이헤이호', 20000, 800, 1000), ('로하이스튜디오', 10000, 1000, 1200), ('토비', 10000, 1000, 1600)) v(name, budget, up_max, stop_over) on v.name = b.name
 where b.id = r.brand_id;
alter table public.ad_report_rules drop constraint if exists ad_report_rules_up_big_chk;
alter table public.ad_report_rules drop column if exists up_big_max, drop column if exists up_big_pct, drop column if exists up_pct, drop column if exists on_hold;
