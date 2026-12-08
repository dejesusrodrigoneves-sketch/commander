-- Defesa contra comandas abertas órfãs; histórico fechado/cancelado pode manter table_id nulo.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'open_order_requires_table') then
    alter table orders
      add constraint open_order_requires_table
      check (status <> 'open' or table_id is not null);
  end if;
end
$$;
