-- PASO 4/8: función transaccional para descontar recetas al registrar una venta.
-- Ejecuta después de 03-funcion-compras.sql.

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

revoke all on function public.record_dish_sale(uuid, integer) from public;
grant execute on function public.record_dish_sale(uuid, integer) to authenticated;
