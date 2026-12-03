-- Defesa contra comandas abertas órfãs; histórico fechado/cancelado pode manter table_id nulo.
alter table orders
  add constraint open_order_requires_table
  check (status <> 'open' or table_id is not null);
