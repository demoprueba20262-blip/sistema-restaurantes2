-- PASO 3/9: función transaccional para registrar compras y lotes con caducidad.
-- Ejecuta después de 02-seguridad.sql.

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

revoke all on function public.add_stock(uuid, numeric, date) from public;
grant execute on function public.add_stock(uuid, numeric, date) to authenticated;
