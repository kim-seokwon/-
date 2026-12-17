-- 첫 화면 매출 5개 집계: 동일한 RLS 적용 order_facts를 한 번만 읽는다.
-- 기존 뷰의 계산식/권한은 유지. 데이터 변경·영구 캐시 없음.
begin;
create or replace function public.sales_bootstrap_v1()
returns jsonb
language sql stable security invoker
set search_path = public, pg_temp
as $function$
WITH facts AS MATERIALIZED (SELECT brand_name,brand_id,platform,order_date,state,pay_amount,paid_amount FROM public.order_facts)
SELECT jsonb_build_object(
'stateTotals', (SELECT coalesce(jsonb_agg(r), '[]'::jsonb) FROM (SELECT brand_name,
    brand_id,
    state,
    (count(*))::integer AS cnt
   FROM facts
  GROUP BY brand_name, brand_id, state) r),
'brandChannel', (SELECT coalesce(jsonb_agg(r), '[]'::jsonb) FROM (SELECT brand_name,
    brand_id,
    platform,
    to_char((order_date AT TIME ZONE 'Asia/Seoul'::text), 'YYYY-MM'::text) AS ym,
    state,
    sum(COALESCE(paid_amount, (0)::numeric)) AS amt,
    (count(*))::integer AS cnt,
    (count(*) FILTER (WHERE (paid_amount > (0)::numeric)))::integer AS paid_cnt
   FROM facts
  WHERE ((order_date IS NOT NULL) AND (pay_amount IS NOT NULL))
  GROUP BY brand_name, brand_id, platform, (to_char((order_date AT TIME ZONE 'Asia/Seoul'::text), 'YYYY-MM'::text)), state) r),
'channel', (SELECT coalesce(jsonb_agg(r), '[]'::jsonb) FROM (SELECT platform,
    to_char((order_date AT TIME ZONE 'Asia/Seoul'::text), 'YYYY-MM'::text) AS ym,
    state,
    sum(COALESCE(paid_amount, (0)::numeric)) AS amt,
    (count(*))::integer AS cnt,
    (count(*) FILTER (WHERE (paid_amount > (0)::numeric)))::integer AS paid_cnt
   FROM facts
  WHERE ((order_date IS NOT NULL) AND (pay_amount IS NOT NULL))
  GROUP BY platform, (to_char((order_date AT TIME ZONE 'Asia/Seoul'::text), 'YYYY-MM'::text)), state) r),
'daily', (SELECT coalesce(jsonb_agg(r), '[]'::jsonb) FROM (SELECT brand_name,
    brand_id,
    ((order_date AT TIME ZONE 'Asia/Seoul'::text))::date AS d,
    COALESCE(sum(COALESCE(pay_amount, (0)::numeric)) FILTER (WHERE (state <> ALL (ARRAY['cancel'::text, 'return'::text]))), (0)::numeric) AS amt,
    (count(*) FILTER (WHERE (state <> ALL (ARRAY['cancel'::text, 'return'::text]))))::integer AS cnt,
    sum(COALESCE(paid_amount, (0)::numeric)) AS paid_amt,
    (count(*) FILTER (WHERE (paid_amount > (0)::numeric)))::integer AS paid_cnt
   FROM facts
  WHERE ((order_date IS NOT NULL) AND (pay_amount IS NOT NULL))
  GROUP BY brand_name, brand_id, (((order_date AT TIME ZONE 'Asia/Seoul'::text))::date)) r),
'monthly', (SELECT coalesce(jsonb_agg(r), '[]'::jsonb) FROM (SELECT brand_name,
    brand_id,
    to_char((order_date AT TIME ZONE 'Asia/Seoul'::text), 'YYYY-MM'::text) AS ym,
    state,
    sum(COALESCE(paid_amount, (0)::numeric)) AS amt,
    (count(*))::integer AS cnt,
    (count(*) FILTER (WHERE (paid_amount > (0)::numeric)))::integer AS paid_cnt
   FROM facts
  WHERE ((order_date IS NOT NULL) AND (pay_amount IS NOT NULL))
  GROUP BY brand_name, brand_id, (to_char((order_date AT TIME ZONE 'Asia/Seoul'::text), 'YYYY-MM'::text)), state) r)
);
$function$;
revoke all on function public.sales_bootstrap_v1() from public, anon;
grant execute on function public.sales_bootstrap_v1() to authenticated;
notify pgrst, 'reload schema';
commit;
