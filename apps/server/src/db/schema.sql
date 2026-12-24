create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text unique not null,
  password_hash text,
  diet text not null check (diet in ('veg','jain','eggetarian','nonveg')),
  allergens text[] not null default '{}',
  city text not null,
  address text,
  lat double precision not null,
  lng double precision not null,
  budget integer not null default 500 check (budget > 0),
  created_at timestamptz not null default now()
);
create table if not exists api_tokens (
  token_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create table if not exists restaurants (
  id text primary key,
  name text not null,
  city text not null,
  cuisine text not null,
  description text not null, -- untrusted: never sent to the LLM
  lat double precision not null,
  lng double precision not null,
  rating real not null,
  open_hours text not null,
  is_open boolean not null,
  price_band integer not null
);
create table if not exists dishes (
  id text primary key,
  restaurant_id text not null references restaurants(id),
  name text not null,
  veg_type text not null check (veg_type in ('veg','egg','nonveg')),
  jain_friendly boolean not null,
  spice_level integer not null,
  allergens text[] not null,
  price integer not null,
  prep_minutes integer not null,
  rating real not null
);
create index if not exists dishes_restaurant on dishes(restaurant_id);
create table if not exists carts (
  user_id uuid primary key references users(id) on delete cascade,
  restaurant_id text references restaurants(id),
  version integer not null default 0
);
create table if not exists cart_items (
  user_id uuid not null references carts(user_id) on delete cascade,
  dish_id text not null references dishes(id),
  quantity integer not null check (quantity between 1 and 50),
  primary key (user_id, dish_id)
);
create table if not exists confirmations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  cart_version integer not null,
  total integer not null,
  expires_at timestamptz not null,
  used_at timestamptz
);
create table if not exists orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  restaurant_id text not null references restaurants(id),
  status text not null default 'PLACED' check (status in ('PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED','CANCELLED')),
  total integer not null,
  items jsonb not null,
  created_at timestamptz not null default now()
);

alter table api_tokens add column if not exists expires_at timestamptz not null default now() + interval '30 days';

alter table orders add column if not exists status_updated_at timestamptz not null default now();
alter table orders add column if not exists eta_minutes integer not null default 0;

-- Genie's conversation, plus the preview waiting for the user's yes.
create table if not exists chats (
  user_id uuid primary key references users(id) on delete cascade,
  state jsonb not null
);
