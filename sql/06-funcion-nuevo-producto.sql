-- PASO 6/9: crea un producto y, opcionalmente, registra su cantidad y caducidad inicial.
-- Ejecuta después de 05-preferencias-tema.sql. También actualiza bases ya existentes.

alter table public.ingredients add column if not exists supplier_name text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.ingredients'::regclass
      and conname = 'ingredients_supplier_name_check'
  ) then
    alter table public.ingredients
      add constraint ingredients_supplier_name_check
      check (supplier_name is null or char_length(trim(supplier_name)) between 1 and 100);
  end if;
end;
$$;

drop function if exists public.create_ingredient_with_stock(text, text, text, numeric, numeric, numeric, numeric, date);

create or replace function public.create_ingredient_with_stock(
  p_name text,
  p_category text,
  p_unit text,
  p_target_quantity numeric,
  p_warning_percent numeric,
  p_critical_percent numeric,
  p_quantity numeric default 0,
  p_expires_at date default null,
  p_supplier_name text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_ingredient_id uuid;
begin
  if v_user_id is null then
    raise exception 'Debes iniciar sesión para agregar un producto.';
  end if;
  if p_quantity is null or p_quantity < 0 then
    raise exception 'La cantidad inicial no puede ser negativa.';
  end if;
  if p_expires_at is not null and p_quantity = 0 then
    raise exception 'Registra una cantidad inicial mayor que cero para guardar su caducidad.';
  end if;
  if p_supplier_name is not null and char_length(trim(p_supplier_name)) > 100 then
    raise exception 'El nombre del proveedor no puede superar los 100 caracteres.';
  end if;

  insert into public.ingredients (
    user_id, name, supplier_name, category, unit, on_hand, target_quantity, warning_percent, critical_percent
  )
  values (
    v_user_id,
    trim(p_name),
    nullif(trim(p_supplier_name), ''),
    p_category,
    trim(p_unit),
    p_quantity,
    p_target_quantity,
    p_warning_percent,
    p_critical_percent
  )
  returning id into v_ingredient_id;

  if p_quantity > 0 then
    insert into public.inventory_lots (
      user_id, ingredient_id, quantity_received, quantity_remaining, expires_at
    )
    values (v_user_id, v_ingredient_id, p_quantity, p_quantity, p_expires_at);

    insert into public.inventory_movements (user_id, ingredient_id, movement_type, quantity, notes)
    values (v_user_id, v_ingredient_id, 'purchase', p_quantity, 'Existencia inicial');
  end if;

  return v_ingredient_id;
end;
$$;

revoke all on function public.create_ingredient_with_stock(text, text, text, numeric, numeric, numeric, numeric, date, text) from public;
grant execute on function public.create_ingredient_with_stock(text, text, text, numeric, numeric, numeric, numeric, date, text) to authenticated;

notify pgrst, 'reload schema';
