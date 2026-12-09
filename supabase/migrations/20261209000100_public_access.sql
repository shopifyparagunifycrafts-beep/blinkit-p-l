-- PUBLIC ACCESS (opt-in, chosen by the owner).
-- After this migration, anyone who has the site link (and therefore the anon key) can read, change and delete
-- ALL P&L months, costs and ad data. There is no login. Do not apply it if the data should stay private.
-- Undo with supabase/rollback/public_access_off.sql.

grant select, insert, update, delete on public.months, public.month_rows, public.storage_only,
  public.cost_master, public.ad_sl_campaigns to anon;

create policy months_public on public.months for all to anon using (true) with check (true);
create policy month_rows_public on public.month_rows for all to anon using (true) with check (true);
create policy storage_only_public on public.storage_only for all to anon using (true) with check (true);
create policy cost_master_public on public.cost_master for all to anon using (true) with check (true);
create policy ad_sl_campaigns_public on public.ad_sl_campaigns for all to anon using (true) with check (true);

grant execute on function public.save_month(jsonb, jsonb, jsonb, jsonb) to anon;
