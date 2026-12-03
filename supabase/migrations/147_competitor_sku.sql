-- 경쟁사 자사몰 상품(SKU) 집계 — 맥의 오픈스큐 매일 수집(run_daily.sh)이 하루 한 번 통째로 갈아 넣는다.
--  competitor_sku      : 그날 판매중 상품 한 줄씩(몰·분류·출시시즌·소재시즌·이름·가격·링크·처음 본 날)
--  화면(마케팅 > 경쟁 브랜드 > 자사몰 상품)은 읽기만 한다. 쓰기는 서버(관리 API)만.
create table if not exists competitor_sku (
  snap_date   date not null,
  shop        text not null,
  product_key text not null,
  name        text,
  price       int,
  category    text not null,
  launch      text,           -- 26FW · 26SS … (대표 이미지 등록월) / null = 미확인
  reg_month   text,           -- YYYY-MM
  material    text,           -- 겨울·여름·간절기·사계절 (상품명 단서)
  first_seen  date,
  is_new      boolean not null default false,   -- 그날 처음 본 것(기준선 제외)
  url         text,
  primary key (snap_date, shop, product_key)
);
create index if not exists idx_csku_date on competitor_sku(snap_date);

alter table competitor_sku enable row level security;
drop policy if exists csku_sel on competitor_sku;
create policy csku_sel on competitor_sku for select to authenticated
  using (get_user_role() = any (array['MASTER','STAFF']));
-- insert/update/delete 정책 없음 = 화면에서 못 쓴다
