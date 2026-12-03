-- Corrige a unicidade: somente um caixa aberto em todo o sistema single-tenant.
drop index if exists one_open_cash_register;
create unique index one_open_cash_register
  on cash_registers ((status = 'open')) where status = 'open';
