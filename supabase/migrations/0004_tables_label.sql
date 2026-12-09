-- Nome da pessoa responsável pela mesa (exibido no card e fotografado na comanda)
alter table dining_tables add column if not exists label text;
