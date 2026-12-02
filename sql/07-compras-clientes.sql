-- PASO 7/8: registra compras de clientes con varios platillos y métodos de pago.
-- Ejecuta después de 06-funcion-nuevo-producto.sql.

create table if not exists public.customer_purchases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  amount_paid numeric(12, 2) not null check (amount_paid > 0),
  currency text not null default 'VES' check (currency in ('VES', 'USD')),
  payment_method text not null check (payment_method in ('efectivo', 'tarjeta', 'transferencia', 'pago_movil', 'otro')),
  created_at timestamptz not null default now()
);

alter table public.customer_purchases
  add column if not exists currency text not null default 'VES';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'customer_purchases_currency_check'
      and conrelid = 'public.customer_purchases'::regclass
  ) then
    alter table public.customer_purchases
      add constraint customer_purchases_currency_check check (currency in ('VES', 'USD'));
  end if;
end;
$$;

create table if not exists public.customer_purchase_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  purchase_id uuid not null references public.customer_purchases(id) on delete cascade,
  dish_id uuid not null references public.dishes(id) on delete restrict,
  servings integer not null check (servings > 0),
  unique (purchase_id, dish_id)
);

create index if not exists customer_purchases_user_recent_idx
  on public.customer_purchases(user_id, created_at desc);
create index if not exists customer_purchase_items_purchase_idx
  on public.customer_purchase_items(user_id, purchase_id);

alter table public.customer_purchases enable row level security;
alter table public.customer_purchase_items enable row level security;

drop policy if exists "Users read their customer purchases" on public.customer_purchases;
create policy "Users read their customer purchases" on public.customer_purchases
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "Users read their customer purchase items" on public.customer_purchase_items;
create policy "Users read their customer purchase items" on public.customer_purchase_items
  for select to authenticated using (user_id = auth.uid());

grant select on public.customer_purchases, public.customer_purchase_items to authenticated;

drop function if exists public.record_customer_purchase(numeric, text, jsonb);

create or replace function public.record_customer_purchase(
  p_amount_paid numeric,
  p_currency text,
  p_payment_method text,
  p_items jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_purchase_id uuid;
  v_item record;
begin
  if v_user_id is null then
    raise exception 'Debes iniciar sesión para registrar una compra.';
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
  if p_items is null or jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Agrega al menos un platillo a la compra.';
  end if;

  insert into public.customer_purchases (user_id, amount_paid, currency, payment_method)
  values (v_user_id, p_amount_paid, p_currency, p_payment_method)
  returning id into v_purchase_id;

  for v_item in
    select item.dish_id, sum(item.servings)::integer as servings
    from jsonb_to_recordset(p_items) as item(dish_id uuid, servings integer)
    group by item.dish_id
    order by item.dish_id
  loop
    if v_item.dish_id is null or v_item.servings is null or v_item.servings <= 0 then
      raise exception 'Cada artículo debe tener un platillo y una cantidad válida.';
    end if;

    perform public.record_dish_sale(v_item.dish_id, v_item.servings);

    insert into public.customer_purchase_items (user_id, purchase_id, dish_id, servings)
    values (v_user_id, v_purchase_id, v_item.dish_id, v_item.servings);
  end loop;

  return v_purchase_id;
end;
$$;

revoke all on function public.record_customer_purchase(numeric, text, text, jsonb) from public;
grant execute on function public.record_customer_purchase(numeric, text, text, jsonb) to authenticated;

notify pgrst, 'reload schema';
