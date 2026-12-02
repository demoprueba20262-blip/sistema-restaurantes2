-- PASO 1/9: crear tablas. Ejecuta este archivo primero en Supabase > SQL Editor.

create table if not exists public.ingredients (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 100),
  supplier_name text constraint ingredients_supplier_name_check check (supplier_name is null or char_length(trim(supplier_name)) between 1 and 100),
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
  sale_price_ves numeric(12, 2) constraint dishes_sale_price_ves_check check (sale_price_ves is null or sale_price_ves > 0),
  sale_price_usd numeric(12, 2) constraint dishes_sale_price_usd_check check (sale_price_usd is null or sale_price_usd > 0),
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
