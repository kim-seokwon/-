begin;
drop function if exists public.sales_bootstrap_v1();
notify pgrst, 'reload schema';
commit;
