import { createRepositories } from "../repositories/index.js?v=cb2";
import { createTablesService } from "./tables.js?v=cb2";
import { createOrdersService } from "./orders.js?v=cb2";
import { createCashService } from "./cash.js?v=cb2";
import { createCatalogService } from "./catalog.js?v=cb2";
import { createImportLegacyService } from "./import-legacy.js?v=cb2";
import { createStatsService } from "./stats.js?v=cb2";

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
