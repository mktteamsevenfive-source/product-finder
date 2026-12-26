import assert from "node:assert/strict";
import { it, mock } from "node:test";
import { searchProducts } from "./product-search";
import { supabase } from "./supabase";

type Row = Record<string, unknown>;

function product(goodId: number, brand: string, overrides: Row = {}): Row {
  return {
    good_id: goodId,
    good_name: "Oven",
    brand,
    product_type: "EQUIPMENT",
    total_stock: 1,
    incoming: 0,
    search_text: "oven",
    ...overrides,
  };
}

function mockProducts(rows: Row[]) {
  return mock.method(supabase, "from", () => {
    let filtered = [...rows];
    let columns = "";
    const query = {
      select(value: string) {
        columns = value;
        return query;
      },
      in(column: string, values: string[]) {
        filtered = filtered.filter((row) => values.includes(String(row[column])));
        return query;
      },
      ilike(column: string, pattern: string) {
        const value = pattern.replaceAll("%", "").toLowerCase();
        filtered = filtered.filter((row) => {
          const actual = String(row[column] || "").toLowerCase();
          return pattern.includes("%") ? actual.includes(value) : actual === value;
        });
        return query;
      },
      or(filters: string) {
        filtered = filtered.filter((row) => {
          if (filters === "total_stock.gt.0,incoming.gt.0") {
            return Number(row.total_stock) > 0 || Number(row.incoming) > 0;
          }
          return filters.split(",").some((filter) => {
            const [column, , pattern] = filter.split(".");
            return String(row[column] || "").toLowerCase()
              .includes(pattern.replaceAll("%", "").toLowerCase());
          });
        });
        return query;
      },
      order() {
        return query;
      },
      async range(from: number, to: number) {
        const page = filtered.slice(from, to + 1);
        return {
          data: columns === "brand" ? page.map(({ brand }) => ({ brand })) : page,
          error: null,
          count: filtered.length,
        };
      },
    };
    return query;
  });
}

it("keeps all matching brands when selecting, switching, clearing, or paging a brand", async () => {
  const rows = Array.from({ length: 501 }, (_, index) => product(index + 1, "HATCO"));
  rows.push(product(502, "LINCAT"), product(503, " lincat "));
  const mocked = mockProducts(rows);
  try {
    for (const [brand, offset, count] of [
      ["", 0, 503],
      ["HATCO", 0, 501],
      ["LINCAT", 0, 1],
      ["HATCO", 100, 501],
      ["MISSING", 0, 0],
      ["", 0, 503],
    ] as const) {
      const result = await searchProducts({ productQuery: "oven", productTypes: ["equipment"], brand, offset });
      assert.deepEqual(result.availableBrands, ["HATCO", "LINCAT"]);
      assert.equal(result.totalCount, count);
      if (brand) assert.ok(result.products.every((row) => row.brand.trim().toUpperCase() === brand));
    }
  } finally {
    mocked.mock.restore();
  }
});

it("limits brand options by the search, product types, and stock filters", async () => {
  const mocked = mockProducts([
    product(1, "HATCO"),
    product(2, "LINCAT", { total_stock: 0, incoming: 2 }),
    product(3, "NO-STOCK", { total_stock: 0 }),
    product(4, "SPARE", { product_type: "SPARE PARTS" }),
    product(5, "OTHER-SEARCH", { search_text: "fridge" }),
  ]);
  try {
    const result = await searchProducts({
      productQuery: "oven", productTypes: ["equipment"], inStockOnly: true, brand: "HATCO",
    });
    assert.deepEqual(result.availableBrands, ["HATCO", "LINCAT"]);
    assert.equal(result.totalCount, 1);
    assert.equal(result.products[0].brand, "HATCO");
  } finally {
    mocked.mock.restore();
  }
});
