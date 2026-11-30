import { createRepositories } from "../repositories/index.js";
import { createTablesService } from "./tables.js";
import { createOrdersService } from "./orders.js";
import { createCashService } from "./cash.js";

export function createServices(pool) {
  const repos = createRepositories();
  return {
    repos,
    tables: createTablesService({ pool, repos }),
    orders: createOrdersService({ pool, repos }),
    cash: createCashService({ pool, repos })
  };
}
