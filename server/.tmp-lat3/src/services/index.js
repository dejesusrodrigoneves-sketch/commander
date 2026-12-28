import { createRepositories } from "../repositories/index.js?v=lat3";
import { createTablesService } from "./tables.js?v=lat3";
import { createOrdersService } from "./orders.js?v=lat3";
import { createCashService } from "./cash.js?v=lat3";
import { createCatalogService } from "./catalog.js?v=lat3";
import { createImportLegacyService } from "./import-legacy.js?v=lat3";
import { createStatsService } from "./stats.js?v=lat3";

export function createServices(pool, storage, config) {
  const repos = createRepositories();
  return {
    repos,
    tables: createTablesService({ pool, repos }),
    orders: createOrdersService({ pool, repos }),
    cash: createCashService({ pool, repos }),
    catalog: createCatalogService({ pool, repos, storage, config }),
    importLegacy: createImportLegacyService({ pool, repos }),
    stats: createStatsService({ pool })
  };
}
