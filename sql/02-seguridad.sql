-- PASO 2/8: índices, Row Level Security y permisos. Ejecuta después de 01-tablas.sql.

create index if not exists ingredients_user_id_idx on public.ingredients(user_id);
create index if not exists dishes_user_id_idx on public.dishes(user_id);
create index if not exists recipe_items_user_id_idx on public.recipe_items(user_id);
create index if not exists inventory_lots_expiry_idx on public.inventory_lots(user_id, expires_at) where quantity_remaining > 0;
create index if not exists inventory_movements_recent_idx on public.inventory_movements(user_id, created_at desc);

alter table public.ingredients enable row level security;
alter table public.dishes enable row level security;
alter table public.recipe_items enable row level security;
alter table public.inventory_lots enable row level security;
alter table public.inventory_movements enable row level security;

drop policy if exists "Users manage their ingredients" on public.ingredients;
create policy "Users manage their ingredients" on public.ingredients
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "Users manage their dishes" on public.dishes;
create policy "Users manage their dishes" on public.dishes
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "Users manage their recipes" on public.recipe_items;
create policy "Users manage their recipes" on public.recipe_items
  for all to authenticated using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.dishes d where d.id = dish_id and d.user_id = auth.uid())
    and exists (select 1 from public.ingredients i where i.id = ingredient_id and i.user_id = auth.uid())
  );

drop policy if exists "Users read their inventory lots" on public.inventory_lots;
create policy "Users read their inventory lots" on public.inventory_lots
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "Users read their movements" on public.inventory_movements;
create policy "Users read their movements" on public.inventory_movements
  for select to authenticated using (user_id = auth.uid());

grant select, insert, update, delete on public.ingredients, public.dishes, public.recipe_items to authenticated;
grant select on public.inventory_lots, public.inventory_movements to authenticated;
