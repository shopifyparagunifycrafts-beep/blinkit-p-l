-- Blinkit Monthly P&L: schema, RLS (allow-list only), and the save_month RPC.
-- Apply with the Supabase MCP / CLI (`supabase db push`) or paste into the SQL editor.

-- ---------------------------------------------------------------------------
-- Allow-list. Only users listed here can read or write anything.
-- Add a user after inviting them:  insert into public.app_users (user_id, email)
--   select id, email from auth.users where email = 'person@example.com';
-- ---------------------------------------------------------------------------
create table public.app_users (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  email      text,
  created_at timestamptz not null default now()
);
alter table public.app_users enable row level security;

-- Helper lives in a schema that PostgREST does not expose, so it is not callable as an API endpoint.
create schema if not exists private;
grant usage on schema private to authenticated;

create or replace function private.is_app_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.app_users where user_id = (select auth.uid()));
$$;
revoke all on function private.is_app_user() from public, anon;
grant execute on function private.is_app_user() to authenticated;

create or replace function private.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- A user may see only their own allow-list row (used by the UI to show "not invited yet").
create policy app_users_select_self on public.app_users
  for select to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- months
-- ---------------------------------------------------------------------------
create table public.months (
  id                     uuid primary key default gen_random_uuid(),
  month                  text not null unique check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  basis                  text not null default '',          -- 'exgst' or '' (saved incl. GST)
  net_payout             numeric,
  customer_payable_gross numeric,
  returns_gross          numeric,
  gst_adj                numeric not null default 0,
  last_stock_date        text,
  breakup                jsonb not null default '[]'::jsonb,
  warnings               jsonb not null default '[]'::jsonb,
  ad_total               numeric,                            -- listing + recommendation + SL banner
  display_spend          numeric not null default 0,
  -- extra fields the app needs to reproduce the artifact's numbers exactly
  source                 text not null default '',
  ads_source             text not null default '',
  assoc_total            numeric,                            -- sum of per-product associated spend (scaling base)
  out_tax                numeric not null default 0,
  fee_gst                numeric not null default 0,
  sl_meta                jsonb,                              -- {source, from, to, pl, rec}
  saved_by               uuid references auth.users (id) on delete set null,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);
create index months_saved_by_idx on public.months (saved_by);
create trigger months_touch before update on public.months
  for each row execute function private.touch_updated_at();

-- ---------------------------------------------------------------------------
-- month_rows (one row per Item ID per month)
-- ---------------------------------------------------------------------------
create table public.month_rows (
  id         uuid primary key default gen_random_uuid(),
  month_id   uuid not null references public.months (id) on delete cascade,
  item_id    text not null,
  sku        text not null default '',
  product_id text not null default '',
  name       text not null default '',
  so         numeric not null default 0,   -- units sold
  re         numeric not null default 0,   -- units returned
  inf        numeric not null default 0,   -- payout inflow (ex GST)
  ref        numeric not null default 0,   -- refund cost
  cs         numeric,                      -- landed cost per unit (null = missing)
  ag         numeric not null default 0,   -- ageing storage
  g          numeric not null default 0,   -- gross sales ex GST
  rg         numeric not null default 0,   -- returned gross ex GST
  asp        numeric not null default 0,
  pr         numeric,
  ad_assoc   numeric,                      -- per-product associated ad spend (null = not loaded)
  st         numeric,                      -- sellable stock at last ageing date
  stl        text,                         -- legacy stock-cover label (only for months seeded from a sheet)
  xs         numeric not null default 0,   -- derived on the fly from SL allocation; kept for completeness
  xd         numeric not null default 0
);
create index month_rows_month_item_idx on public.month_rows (month_id, item_id);

-- ---------------------------------------------------------------------------
-- storage_only (items with ageing charges but no sales)
-- ---------------------------------------------------------------------------
create table public.storage_only (
  id       uuid primary key default gen_random_uuid(),
  month_id uuid not null references public.months (id) on delete cascade,
  item_id  text not null,
  sku      text not null default '',
  name     text not null default '',
  ag       numeric not null default 0,
  st       numeric
);
create index storage_only_month_idx on public.storage_only (month_id);

-- ---------------------------------------------------------------------------
-- cost_master (landed cost per Item ID, shared across months)
-- ---------------------------------------------------------------------------
create table public.cost_master (
  item_id    text primary key,
  sku        text not null default '',
  product_id text not null default '',
  name       text not null default '',
  cs         numeric,
  updated_at timestamptz not null default now()
);
create trigger cost_master_touch before update on public.cost_master
  for each row execute function private.touch_updated_at();

-- ---------------------------------------------------------------------------
-- ad_sl_campaigns (SL banner campaigns and their SKU mapping, per month)
-- ---------------------------------------------------------------------------
create table public.ad_sl_campaigns (
  id          uuid primary key default gen_random_uuid(),
  month_id    uuid not null references public.months (id) on delete cascade,
  campaign_id text not null default '',
  campaign    text not null default '',
  spend       numeric not null default 0,
  skus        jsonb not null default '[]'::jsonb,
  how         text not null default ''
);
create index ad_sl_campaigns_month_idx on public.ad_sl_campaigns (month_id);

-- ---------------------------------------------------------------------------
-- RLS: authenticated AND on the allow-list. No anon access at all.
-- ---------------------------------------------------------------------------
alter table public.months          enable row level security;
alter table public.month_rows      enable row level security;
alter table public.storage_only    enable row level security;
alter table public.cost_master     enable row level security;
alter table public.ad_sl_campaigns enable row level security;

create policy months_all on public.months
  for all to authenticated
  using ((select private.is_app_user()))
  with check ((select private.is_app_user()));

create policy month_rows_all on public.month_rows
  for all to authenticated
  using ((select private.is_app_user()))
  with check ((select private.is_app_user()));

create policy storage_only_all on public.storage_only
  for all to authenticated
  using ((select private.is_app_user()))
  with check ((select private.is_app_user()));

create policy cost_master_all on public.cost_master
  for all to authenticated
  using ((select private.is_app_user()))
  with check ((select private.is_app_user()));

create policy ad_sl_campaigns_all on public.ad_sl_campaigns
  for all to authenticated
  using ((select private.is_app_user()))
  with check ((select private.is_app_user()));

revoke all on public.app_users, public.months, public.month_rows, public.storage_only,
  public.cost_master, public.ad_sl_campaigns from anon;

-- ---------------------------------------------------------------------------
-- save_month: replace a month atomically (upsert months row, delete + insert children).
-- SECURITY INVOKER, so RLS still applies to the caller.
-- ---------------------------------------------------------------------------
create or replace function public.save_month(
  p_month     jsonb,
  p_rows      jsonb,
  p_storage   jsonb,
  p_campaigns jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into public.months as m (
    month, basis, net_payout, customer_payable_gross, returns_gross, gst_adj, last_stock_date,
    breakup, warnings, ad_total, display_spend, source, ads_source, assoc_total, out_tax, fee_gst,
    sl_meta, saved_by
  ) values (
    p_month->>'month',
    coalesce(p_month->>'basis', ''),
    nullif(p_month->>'net_payout', '')::numeric,
    nullif(p_month->>'customer_payable_gross', '')::numeric,
    nullif(p_month->>'returns_gross', '')::numeric,
    coalesce(nullif(p_month->>'gst_adj', '')::numeric, 0),
    p_month->>'last_stock_date',
    coalesce(p_month->'breakup', '[]'::jsonb),
    coalesce(p_month->'warnings', '[]'::jsonb),
    nullif(p_month->>'ad_total', '')::numeric,
    coalesce(nullif(p_month->>'display_spend', '')::numeric, 0),
    coalesce(p_month->>'source', ''),
    coalesce(p_month->>'ads_source', ''),
    nullif(p_month->>'assoc_total', '')::numeric,
    coalesce(nullif(p_month->>'out_tax', '')::numeric, 0),
    coalesce(nullif(p_month->>'fee_gst', '')::numeric, 0),
    case when jsonb_typeof(p_month->'sl_meta') = 'object' then p_month->'sl_meta' else null end,
    (select auth.uid())
  )
  on conflict (month) do update set
    basis = excluded.basis,
    net_payout = excluded.net_payout,
    customer_payable_gross = excluded.customer_payable_gross,
    returns_gross = excluded.returns_gross,
    gst_adj = excluded.gst_adj,
    last_stock_date = excluded.last_stock_date,
    breakup = excluded.breakup,
    warnings = excluded.warnings,
    ad_total = excluded.ad_total,
    display_spend = excluded.display_spend,
    source = excluded.source,
    ads_source = excluded.ads_source,
    assoc_total = excluded.assoc_total,
    out_tax = excluded.out_tax,
    fee_gst = excluded.fee_gst,
    sl_meta = excluded.sl_meta,
    saved_by = excluded.saved_by
  returning m.id into v_id;

  delete from public.month_rows      where month_id = v_id;
  delete from public.storage_only    where month_id = v_id;
  delete from public.ad_sl_campaigns where month_id = v_id;

  insert into public.month_rows (month_id, item_id, sku, product_id, name, so, re, inf, ref, cs, ag, g, rg, asp, pr, ad_assoc, st, stl)
  select v_id, r.item_id, coalesce(r.sku, ''), coalesce(r.product_id, ''), coalesce(r.name, ''),
         coalesce(r.so, 0), coalesce(r.re, 0), coalesce(r.inf, 0), coalesce(r.ref, 0), r.cs,
         coalesce(r.ag, 0), coalesce(r.g, 0), coalesce(r.rg, 0), coalesce(r.asp, 0), r.pr, r.ad_assoc, r.st, r.stl
  from jsonb_to_recordset(coalesce(p_rows, '[]'::jsonb)) as r(
    item_id text, sku text, product_id text, name text, so numeric, re numeric, inf numeric, ref numeric,
    cs numeric, ag numeric, g numeric, rg numeric, asp numeric, pr numeric, ad_assoc numeric, st numeric, stl text
  );

  insert into public.storage_only (month_id, item_id, sku, name, ag, st)
  select v_id, s.item_id, coalesce(s.sku, ''), coalesce(s.name, ''), coalesce(s.ag, 0), s.st
  from jsonb_to_recordset(coalesce(p_storage, '[]'::jsonb)) as s(
    item_id text, sku text, name text, ag numeric, st numeric
  );

  insert into public.ad_sl_campaigns (month_id, campaign_id, campaign, spend, skus, how)
  select v_id, c.campaign_id, coalesce(c.campaign, ''), coalesce(c.spend, 0), coalesce(c.skus, '[]'::jsonb), coalesce(c.how, '')
  from jsonb_to_recordset(coalesce(p_campaigns, '[]'::jsonb)) as c(
    campaign_id text, campaign text, spend numeric, skus jsonb, how text
  );

  return v_id;
end;
$$;

revoke all on function public.save_month(jsonb, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.save_month(jsonb, jsonb, jsonb, jsonb) to authenticated, service_role;
