-- Ejecuta este archivo en Supabase > SQL Editor.
-- Los datos se aíslan por usuario autenticado mediante Row Level Security.

create table if not exists public.ingredients (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 100),
  category text not null check (category in ('vegetales', 'lacteos', 'carnes', 'granos', 'condimentos', 'otros')),
  unit text not null check (char_length(trim(unit)) between 1 and 20),
  on_hand numeric(12, 3) not null default 0 check (on_hand >= 0),
  target_quantity numeric(12, 3) not null check (target_quantity > 0),
  warning_percent numeric(5, 2) not null default 50 check (warning_percent > 0 and warning_percent < 100),
  critical_percent numeric(5, 2) not null default 20 check (critical_percent >= 0 and critical_percent < warning_percent),
  created_at timestamptz not null default now(),
  unique (user_id, name)
);

create table if not exists public.dishes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 100),
  created_at timestamptz not null default now(),
  unique (user_id, name)
);

create table if not exists public.recipe_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  dish_id uuid not null references public.dishes(id) on delete cascade,
  ingredient_id uuid not null references public.ingredients(id) on delete cascade,
  quantity_per_serving numeric(12, 3) not null check (quantity_per_serving > 0),
  created_at timestamptz not null default now(),
  unique (dish_id, ingredient_id)
);

create table if not exists public.inventory_lots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  ingredient_id uuid not null references public.ingredients(id) on delete cascade,
  quantity_received numeric(12, 3) not null check (quantity_received > 0),
  quantity_remaining numeric(12, 3) not null check (quantity_remaining >= 0),
  expires_at date,
  received_at timestamptz not null default now(),
  check (quantity_remaining <= quantity_received)
);

create table if not exists public.inventory_movements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  ingredient_id uuid not null references public.ingredients(id) on delete cascade,
  movement_type text not null check (movement_type in ('purchase', 'sale')),
  quantity numeric(12, 3) not null check (quantity <> 0),
  notes text,
  created_at timestamptz not null default now()
);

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

create or replace function public.add_stock(
  p_ingredient_id uuid,
  p_quantity numeric,
  p_expires_at date default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'Debes iniciar sesión para registrar una compra.';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'La cantidad de la compra debe ser mayor que cero.';
  end if;

  update public.ingredients
  set on_hand = on_hand + p_quantity
  where id = p_ingredient_id and user_id = v_user_id;

  if not found then
    raise exception 'No se encontró el producto en tu inventario.';
  end if;

  insert into public.inventory_lots (user_id, ingredient_id, quantity_received, quantity_remaining, expires_at)
  values (v_user_id, p_ingredient_id, p_quantity, p_quantity, p_expires_at);

  insert into public.inventory_movements (user_id, ingredient_id, movement_type, quantity, notes)
  values (v_user_id, p_ingredient_id, 'purchase', p_quantity, 'Compra registrada');
end;
$$;

create or replace function public.record_dish_sale(
  p_dish_id uuid,
  p_servings integer
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_dish_name text;
  v_recipe record;
  v_lot record;
  v_remaining numeric(12, 3);
  v_take numeric(12, 3);
begin
  if v_user_id is null then
    raise exception 'Debes iniciar sesión para registrar una venta.';
  end if;
  if p_servings is null or p_servings <= 0 then
    raise exception 'La cantidad de porciones debe ser mayor que cero.';
  end if;

  select name into v_dish_name
  from public.dishes
  where id = p_dish_id and user_id = v_user_id
  for update;
  if not found then
    raise exception 'No se encontró el platillo en tu menú.';
  end if;

  if not exists (select 1 from public.recipe_items where dish_id = p_dish_id and user_id = v_user_id) then
    raise exception 'Agrega ingredientes a la receta antes de registrar una venta.';
  end if;

  -- Bloquea ingredientes para validar y descontar sin permitir que otra venta consuma el mismo stock.
  perform i.id
  from public.ingredients i
  join public.recipe_items ri on ri.ingredient_id = i.id
  where ri.dish_id = p_dish_id and ri.user_id = v_user_id and i.user_id = v_user_id
  order by i.id
  for update of i;

  for v_recipe in
    select i.id, i.name, i.on_hand, ri.quantity_per_serving * p_servings as needed
    from public.recipe_items ri
    join public.ingredients i on i.id = ri.ingredient_id
    where ri.dish_id = p_dish_id and ri.user_id = v_user_id and i.user_id = v_user_id
  loop
    if v_recipe.on_hand < v_recipe.needed then
      raise exception 'Existencias insuficientes de "%": hay %, se necesitan %.',
        v_recipe.name, v_recipe.on_hand, v_recipe.needed;
    end if;
  end loop;

  for v_recipe in
    select i.id, i.name, ri.quantity_per_serving * p_servings as needed
    from public.recipe_items ri
    join public.ingredients i on i.id = ri.ingredient_id
    where ri.dish_id = p_dish_id and ri.user_id = v_user_id and i.user_id = v_user_id
  loop
    v_remaining := v_recipe.needed;
    for v_lot in
      select id, quantity_remaining
      from public.inventory_lots
      where ingredient_id = v_recipe.id and user_id = v_user_id and quantity_remaining > 0
      order by expires_at asc nulls last, received_at asc
      for update
    loop
      exit when v_remaining <= 0;
      v_take := least(v_remaining, v_lot.quantity_remaining);
      update public.inventory_lots
      set quantity_remaining = quantity_remaining - v_take
      where id = v_lot.id;
      v_remaining := v_remaining - v_take;
    end loop;

    update public.ingredients
    set on_hand = on_hand - v_recipe.needed
    where id = v_recipe.id and user_id = v_user_id;

    insert into public.inventory_movements (user_id, ingredient_id, movement_type, quantity, notes)
    values (v_user_id, v_recipe.id, 'sale', -v_recipe.needed, 'Venta: ' || v_dish_name || ' (' || p_servings || ' porciones)');
  end loop;
end;
$$;

revoke all on function public.add_stock(uuid, numeric, date) from public;
revoke all on function public.record_dish_sale(uuid, integer) from public;
grant execute on function public.add_stock(uuid, numeric, date) to authenticated;
grant execute on function public.record_dish_sale(uuid, integer) to authenticated;

grant select, insert, update, delete on public.ingredients, public.dishes, public.recipe_items to authenticated;
grant select on public.inventory_lots, public.inventory_movements to authenticated;
