export const state = {
  tables: [],
  products: [],
  categories: [],
  cash: null,
  todaySales: 0,
  order: null,
  selectedCategory: "Todos",
  catalogSearch: ""
};

export function patchState(patch) {
  Object.assign(state, patch);
}
