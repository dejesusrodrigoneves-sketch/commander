-- Commander — esquema inicial (single-tenant, sem auth nesta versao)
create extension if not exists pgcrypto;

create table if not exists categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  active boolean not null default true,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists categories_name_ci_unique
  on categories (lower(btrim(name)));

create table if not exists products (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references categories (id) on delete restrict,
  name text not null,
  description text,
  price numeric(12, 2) not null check (price > 0),
  image_path text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists products_category_idx on products (category_id);

-- remocao de mesa e fisica; orders.table_id vira null e table_number preserva o historico
create table if not exists dining_tables (
  id uuid primary key default gen_random_uuid(),
  number integer not null unique check (number > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists cash_registers (
  id uuid primary key default gen_random_uuid(),
  status text not null check (status in ('open', 'closed')),
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  opening_amount numeric(12, 2) not null check (opening_amount >= 0),
  expected_cash numeric(12, 2),
  informed_cash numeric(12, 2),
  difference numeric(12, 2),
  notes text,
  created_at timestamptz not null default now()
);
create unique index if not exists one_open_cash_register
  on cash_registers (id) where status = 'open';

create table if not exists cash_movements (
  id uuid primary key default gen_random_uuid(),
  cash_register_id uuid not null references cash_registers (id),
  type text not null check (type in ('withdrawal', 'addition')),
  amount numeric(12, 2) not null check (amount > 0),
  description text not null,
  created_at timestamptz not null default now()
);
create index if not exists cash_movements_register_idx on cash_movements (cash_register_id);

create table if not exists orders (
  id uuid primary key default gen_random_uuid(),
  table_id uuid references dining_tables (id) on delete set null,
  table_number integer not null,
  cash_register_id uuid references cash_registers (id),
  status text not null check (status in ('open', 'closed', 'cancelled')),
  payment_method text check (payment_method in ('Pix', 'Dinheiro', 'Cartão de crédito', 'Cartão de débito')),
  total numeric(12, 2) not null default 0,
  opened_at timestamptz,
  closed_at timestamptz,
  cancelled_at timestamptz,
  source text not null default 'app',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists one_open_order_per_table
  on orders (table_id) where status = 'open';
create index if not exists orders_status_idx on orders (status);
create index if not exists orders_register_idx on orders (cash_register_id);
create index if not exists orders_closed_at_idx on orders (closed_at);

-- fotografia do momento da venda: editar/excluir produto nao altera vendas fechadas
create table if not exists order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders (id) on delete cascade,
  product_id uuid references products (id) on delete set null,
  product_name text not null,
  unit_price numeric(12, 2) not null check (unit_price >= 0),
  quantity integer not null check (quantity > 0),
  line_total numeric(12, 2) not null check (line_total >= 0),
  created_at timestamptz not null default now()
);
create index if not exists order_items_order_idx on order_items (order_id);

create table if not exists import_locks (
  id uuid primary key default gen_random_uuid(),
  content_hash text not null unique,
  result jsonb not null,
  created_at timestamptz not null default now()
);
