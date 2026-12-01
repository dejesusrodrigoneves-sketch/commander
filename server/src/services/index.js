import { createRepositories } from "../repositories/index.js";
import { createTablesService } from "./tables.js";
import { createOrdersService } from "./orders.js";
import { createCashService } from "./cash.js";
import { createCatalogService } from "./catalog.js";
import { createImportLegacyService } from "./import-legacy.js";

export function createServices(pool, storage, config) {
  const repos = createRepositories();
  return {
    repos,
    tables: createTablesService({ pool, repos }),
    orders: createOrdersService({ pool, repos }),
    cash: createCashService({ pool, repos }),
    catalog: createCatalogService({ pool, repos, storage, config }),
    importLegacy: createImportLegacyService({ pool, repos })
  };
}
