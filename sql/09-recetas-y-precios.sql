-- PASO 9/9: guarda los precios de cada platillo y su receta completa en una sola operación.
-- Ejecuta después de 08-egresos-reposicion.sql.

alter table public.dishes
  add column if not exists sale_price_ves numeric(12, 2),
  add column if not exists sale_price_usd numeric(12, 2);

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.dishes'::regclass
      and conname = 'dishes_sale_price_ves_check'
  ) then
    alter table public.dishes
      add constraint dishes_sale_price_ves_check
      check (sale_price_ves is null or sale_price_ves > 0);
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.dishes'::regclass
      and conname = 'dishes_sale_price_usd_check'
  ) then
    alter table public.dishes
      add constraint dishes_sale_price_usd_check
      check (sale_price_usd is null or sale_price_usd > 0);
  end if;
end;
$$;

create or replace function public.save_dish_recipe(
  p_dish_id uuid,
  p_sale_price_ves numeric,
  p_sale_price_usd numeric,
  p_items jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_item record;
begin
  if v_user_id is null then
    raise exception 'Debes iniciar sesión para guardar una receta.';
  end if;
  if p_dish_id is null then
    raise exception 'Selecciona un platillo.';
  end if;
  if p_sale_price_ves is null or p_sale_price_ves <= 0
    or p_sale_price_usd is null or p_sale_price_usd <= 0 then
    raise exception 'Ingresa un precio mayor que cero en Bs. y USD.';
  end if;
  if p_items is null or jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'La receta debe contener una lista de ingredientes.';
  end if;
  if jsonb_array_length(p_items) = 0 then
    raise exception 'Agrega al menos un ingrediente a la receta.';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_items) as item(ingredient_id uuid, quantity_per_serving numeric)
    where item.ingredient_id is null
      or item.quantity_per_serving is null
      or item.quantity_per_serving <= 0
  ) then
    raise exception 'Cada ingrediente debe tener una cantidad por porción mayor que cero.';
  end if;
  if exists (
    select 1
    from (
      select distinct item.ingredient_id
      from jsonb_to_recordset(p_items) as item(ingredient_id uuid, quantity_per_serving numeric)
    ) requested
    left join public.ingredients i
      on i.id = requested.ingredient_id and i.user_id = v_user_id
    where i.id is null
  ) then
    raise exception 'Uno o más ingredientes no existen en tu inventario.';
  end if;

  update public.dishes
  set sale_price_ves = p_sale_price_ves,
      sale_price_usd = p_sale_price_usd
  where id = p_dish_id and user_id = v_user_id;
  if not found then
    raise exception 'No se encontró el platillo en tu menú.';
  end if;

  delete from public.recipe_items
  where dish_id = p_dish_id and user_id = v_user_id;

  for v_item in
    select item.ingredient_id, sum(item.quantity_per_serving) as quantity_per_serving
    from jsonb_to_recordset(p_items) as item(ingredient_id uuid, quantity_per_serving numeric)
    group by item.ingredient_id
  loop
    insert into public.recipe_items (user_id, dish_id, ingredient_id, quantity_per_serving)
    values (v_user_id, p_dish_id, v_item.ingredient_id, v_item.quantity_per_serving);
  end loop;

  return p_dish_id;
end;
$$;

revoke all on function public.save_dish_recipe(uuid, numeric, numeric, jsonb) from public;
grant execute on function public.save_dish_recipe(uuid, numeric, numeric, jsonb) to authenticated;

notify pgrst, 'reload schema';
