// Carregamento inicial resiliente: um endpoint falhando não pode derrubar o app.
export async function loadInitialData(api) {
  const [tablesR, categoriesR, productsR, todayR] = await Promise.allSettled([
    api.listTables(),
    api.listCategories(),
    api.listProducts(),
    api.todaySales()
  ]);
  const val = (r, fallback) => (r.status === "fulfilled" && r.value != null ? r.value : fallback);
  const failed = [tablesR, categoriesR, productsR, todayR].filter(r => r.status === "rejected").map(r => r.reason);
  return {
    data: {
      tables: val(tablesR, []),
      categories: val(categoriesR, []),
      products: val(productsR, []),
      todaySales: Number(val(todayR, null)?.total ?? 0)
    },
    failed
  };
}
