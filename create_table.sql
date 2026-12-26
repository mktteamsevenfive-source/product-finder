-- Bootstrap the full products schema used by the app and its sync scripts.
create table if not exists products (
  good_id bigint primary key,
  good_code text,
  good_name text,
  good_market_name text,
  category text,
  unit_name text,
  price numeric default 0,
  brand text,
  product_type text,
  power_type text,
  category1 text,
  category2 text,
  total_stock numeric default 0,
  incoming numeric default 0,
  url text,
  image text,
  title text,
  features text,
  features_and_specifications text,
  main_category text,
  sub_category text,
  stock_ni numeric default 0,
  stock_sh numeric default 0,
  stock_pk numeric default 0,
  stock_sm numeric default 0,
  stock_04 numeric default 0,
  now text,
  search_text text,
  search_text_thai text,
  sync_source text,
  sync_run_id text,
  updated_at timestamptz default now()
);
alter table products add column if not exists sync_source text;
alter table products add column if not exists sync_run_id text;

-- Upgrade a products table previously created with only the website fields.
alter table products add column if not exists good_code text;
alter table products add column if not exists good_name text;
alter table products add column if not exists good_market_name text;
alter table products add column if not exists category text;
alter table products add column if not exists unit_name text;
alter table products add column if not exists price numeric default 0;
alter table products add column if not exists brand text;
alter table products add column if not exists product_type text;
alter table products add column if not exists power_type text;
alter table products add column if not exists category1 text;
alter table products add column if not exists category2 text;
alter table products add column if not exists total_stock numeric default 0;
alter table products add column if not exists incoming numeric default 0;
alter table products add column if not exists url text;
alter table products add column if not exists image text;
alter table products add column if not exists features text;
alter table products add column if not exists features_and_specifications text;
alter table products add column if not exists main_category text;
alter table products add column if not exists sub_category text;
alter table products add column if not exists stock_ni numeric default 0;
alter table products add column if not exists stock_sh numeric default 0;
alter table products add column if not exists stock_pk numeric default 0;
alter table products add column if not exists stock_sm numeric default 0;
alter table products add column if not exists stock_04 numeric default 0;
alter table products add column if not exists now text;
alter table products add column if not exists search_text text;
alter table products add column if not exists search_text_thai text;
alter table products add column if not exists sync_source text;
alter table products add column if not exists sync_run_id text;

create index if not exists idx_products_main_category on products(main_category);
create index if not exists idx_products_sub_category on products(sub_category);
create index if not exists idx_products_good_code on products(good_code);
create index if not exists idx_products_brand on products(brand);
create index if not exists idx_products_product_type on products(product_type);
create index if not exists idx_products_total_stock on products(total_stock desc);

-- เปิด Row Level Security (RLS)
alter table products enable row level security;

drop policy if exists "Allow all read" on products;
drop policy if exists "Allow all insert" on products;
drop policy if exists "Allow all update" on products;
drop policy if exists "Allow all read full" on products;
drop policy if exists "Allow all insert full" on products;
drop policy if exists "Allow all update full" on products;
drop policy if exists "Public catalog read" on products;

create policy "Public catalog read"
  on products for select to anon, authenticated
  using (true);

revoke all on table products from public, anon, authenticated;
grant select on table products to anon, authenticated;

create table if not exists warehouse_locations (
  id bigint primary key,
  good_id bigint not null,
  good_code text,
  stock_code text,
  inve_code text,
  loca_code text,
  remaqty numeric default 0,
  sync_run_id text,
  updated_at timestamptz default now()
);
create index if not exists idx_warehouse_locations_good_id on warehouse_locations(good_id);
create index if not exists idx_warehouse_locations_good_code on warehouse_locations(good_code);
create index if not exists idx_warehouse_locations_location on warehouse_locations(stock_code, inve_code, loca_code);
alter table warehouse_locations enable row level security;
drop policy if exists "Public warehouse locations read" on warehouse_locations;
create policy "Public warehouse locations read"
  on warehouse_locations for select to anon, authenticated
  using (true);
revoke all on table warehouse_locations from public, anon, authenticated;
grant select on table warehouse_locations to anon, authenticated;

create table if not exists incoming_shipments (
  sheet_row bigint primary key,
  good_id bigint,
  good_code text,
  container_closed_date date,
  departure_date date,
  arrival_bangkok_date date,
  office_arrival_date date,
  vessel_name text,
  shipment_name text,
  sync_run_id text,
  updated_at timestamptz default now()
);
alter table incoming_shipments add column if not exists shipment_name text;
create index if not exists idx_incoming_shipments_good_id on incoming_shipments(good_id);
create index if not exists idx_incoming_shipments_good_code on incoming_shipments(good_code);
alter table incoming_shipments enable row level security;
drop policy if exists "Public incoming shipments read" on incoming_shipments;
create policy "Public incoming shipments read"
  on incoming_shipments for select to anon, authenticated
  using (true);
revoke all on table incoming_shipments from public, anon, authenticated;
grant select on table incoming_shipments to anon, authenticated;
