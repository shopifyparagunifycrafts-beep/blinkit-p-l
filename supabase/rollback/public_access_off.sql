-- Turns public access back off (restores allow-list-only access).
drop policy if exists months_public on public.months;
drop policy if exists month_rows_public on public.month_rows;
drop policy if exists storage_only_public on public.storage_only;
drop policy if exists cost_master_public on public.cost_master;
drop policy if exists ad_sl_campaigns_public on public.ad_sl_campaigns;
revoke all on public.months, public.month_rows, public.storage_only, public.cost_master, public.ad_sl_campaigns from anon;
revoke execute on function public.save_month(jsonb, jsonb, jsonb, jsonb) from anon;
