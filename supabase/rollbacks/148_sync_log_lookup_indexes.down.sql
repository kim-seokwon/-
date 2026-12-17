-- 148 되돌리기: 추가한 색인 2개만 삭제(데이터 영향 없음)
drop index if exists public.idx_synclog_type_run;
drop index if exists public.idx_synclog_ok_mall_run;
