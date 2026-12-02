-- PASO 8/8: registra el costo y método de pago al reponer inventario.
-- Ejecuta después de 07-compras-clientes.sql.

create table if not exists public.inventory_expenses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  ingredient_id uuid not null references public.ingredients(id) on delete restrict,
  quantity numeric(12, 3) not null check (quantity > 0),
  amount_paid numeric(12, 2) not null check (amount_paid > 0),
  currency text not null check (currency in ('VES', 'USD')),
  payment_method text not null check (payment_method in ('efectivo', 'tarjeta', 'transferencia', 'pago_movil', 'otro')),
  created_at timestamptz not null default now()
);

create index if not exists inventory_expenses_user_recent_idx
  on public.inventory_expenses(user_id, created_at desc);

alter table public.inventory_expenses enable row level security;

drop policy if exists "Users read their inventory expenses" on public.inventory_expenses;
create policy "Users read their inventory expenses" on public.inventory_expenses
  for select to authenticated using (user_id = auth.uid());

grant select on public.inventory_expenses to authenticated;

drop function if exists public.add_stock(uuid, numeric, date);

create or replace function public.add_stock(
  p_ingredient_id uuid,
  p_quantity numeric,
  p_expires_at date,
  p_amount_paid numeric,
  p_currency text,
  p_payment_method text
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
    raise exception 'Debes iniciar sesión para registrar una reposición.';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'La cantidad de la reposición debe ser mayor que cero.';
  end if;
  if p_amount_paid is null or p_amount_paid <= 0 then
    raise exception 'El monto pagado debe ser mayor que cero.';
  end if;
  if p_currency is null or p_currency not in ('VES', 'USD') then
    raise exception 'Selecciona una moneda válida.';
  end if;
  if p_payment_method is null or p_payment_method not in ('efectivo', 'tarjeta', 'transferencia', 'pago_movil', 'otro') then
    raise exception 'Selecciona un método de pago válido.';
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
  values (v_user_id, p_ingredient_id, 'purchase', p_quantity, 'Reposición de inventario');

  insert into public.inventory_expenses (
    user_id, ingredient_id, quantity, amount_paid, currency, payment_method
  )
  values (
    v_user_id, p_ingredient_id, p_quantity, p_amount_paid, p_currency, p_payment_method
  );
end;
$$;

revoke all on function public.add_stock(uuid, numeric, date, numeric, text, text) from public;
grant execute on function public.add_stock(uuid, numeric, date, numeric, text, text) to authenticated;

notify pgrst, 'reload schema';
