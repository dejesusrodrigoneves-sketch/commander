-- Nome fotografado na abertura da comanda (copiado de dining_tables.label)
alter table orders add column if not exists customer_name text;
