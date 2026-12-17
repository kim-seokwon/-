-- 148: sync_log 조회용 색인 2개 (홈 첫 진입 느림·집계 500 대응, 12-17)
--  변경 전 상태: sync_log 색인 = pkey / idx_synclog_run(run_at desc) / org_id / idx_synclog_type_result_run(type,result,run_at desc). 뷰·함수·데이터는 건드리지 않는다.
--  근거(authenticated MASTER 로 EXPLAIN ANALYZE, 임시 사본에 색인을 만들어 시험하고 롤백):
--   ① ig:competitors 'ok 또는 detail.ok>0' 마지막 1건: run_at 색인을 거꾸로 3만 줄 걸러냄 862ms → 2.9ms (11-19부터 ok 가 없어 표 전체를 훑는다)
--   ② type in (몰:pull_orders, 몰:error) order by run_at desc limit 30 (몰마다 호출): 82ms → 0.16ms
--   ③ channel_health 뷰의 split_part(type,':',1)=mall_key and result='ok' max(run_at): 표현식이라 색인을 못 타 몰 6개×5회 반복 훑음 → 0.06ms
create index if not exists idx_synclog_type_run on public.sync_log (type, run_at desc);
create index if not exists idx_synclog_ok_mall_run on public.sync_log ((split_part(type, ':', 1)), run_at desc) where result = 'ok';
