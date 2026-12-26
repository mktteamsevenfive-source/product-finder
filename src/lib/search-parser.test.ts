import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Product } from "./types";
import {
  filterProduct,
  isProductTypeSelected,
  parseProductQuery,
  parseSpecQuery,
  sortProducts,
} from "./search-parser";

const makeProduct = (overrides: Partial<Product> = {}): Product => ({
  goodId: 1,
  goodCode: "SKU-1",
  goodName: "Commercial fryer",
  price: 0,
  brand: "Sevenfive",
  productType: "EQUIPMENT",
  powerType: "ELECTRICITY",
  category1: "Kitchen equipment",
  category2: "",
  totalStock: 0,
  incoming: 0,
  url: "",
  image: "",
  title: "Commercial fryer",
  features: "3.5kw 220v 8l GN 1/1 single tank double basket stainless steel",
  mainCategory: "",
  subCategory: "",
  stockNI: 0,
  stockSH: 0,
  stockPK: 0,
  stockSM: 0,
  stock04: 0,
  now: "",
  ...overrides,
});

describe("isProductTypeSelected", () => {
  const productTypes = [
    ["EQUIPMENT", "equipment"],
    ["SPARE_PARTS", "spare"],
    ["spare parts", "spare"],
    ["GENERAL PRODUCT", "other"],
    ["ACCESSORY", "other"],
    ["CONSUMABLE", "other"],
    ["ใช้ภายใน", "other"],
  ] as const;

  for (const [productType, selectedType] of productTypes) {
    it(`matches ${productType} as ${selectedType}`, () => {
      assert.equal(isProductTypeSelected(productType, [selectedType]), true);
    });
  }

  it("rejects a product type outside the selected categories", () => {
    assert.equal(isProductTypeSelected("SPARE_PARTS", ["equipment"]), false);
  });
});

describe("parseProductQuery", () => {
  it("removes generic stop words and normalizes remaining terms", () => {
    assert.deepEqual(parseProductQuery("Find ELECTRIC   Fryer models"), {
      words: ["electric", "fryer"],
    });
  });
});

describe("parseSpecQuery", () => {
  it("normalizes multiple numeric specs and power type", () => {
    assert.deepEqual(parseSpecQuery("8l electric 3.5kw 220v GN 1 / 1 2 tanks double basket"), {
      powerType: "ELECTRICITY",
      wattage: 3500,
      voltage: 220,
      capacityLitres: 8,
      gnSize: "1/1",
      tanks: 2,
      baskets: 2,
      words: [],
    });
  });

  it("keeps unmatched descriptive words for text filtering", () => {
    assert.deepEqual(parseSpecQuery("gas 8 litres stainless steel"), {
      powerType: "GAS",
      wattage: null,
      voltage: null,
      capacityLitres: 8,
      gnSize: "",
      tanks: null,
      baskets: null,
      words: ["stainless", "steel"],
    });
  });

  it("returns an empty spec structure for an empty query", () => {
    assert.deepEqual(parseSpecQuery("  "), {
      powerType: "",
      wattage: null,
      voltage: null,
      capacityLitres: null,
      gnSize: "",
      tanks: null,
      baskets: null,
      words: [],
    });
  });
});

describe("filterProduct", () => {
  it("matches requested specs using product features and remaining words", () => {
    const product = makeProduct();
    const productSearch = parseProductQuery("fryer");
    const specSearch = parseSpecQuery(
      "electric 3500w 220v 8l GN 1/1 single tank double basket stainless steel"
    );

    assert.equal(filterProduct(product, productSearch, specSearch, ["equipment"]), true);
  });

  it("rejects a conflicting primary wattage instead of accepting a feature fallback", () => {
    const product = makeProduct({
      goodName: "Commercial fryer 2kw",
      features: "3.5kw 220v 8l GN 1/1 single tank double basket stainless steel",
    });
    const specSearch = parseSpecQuery("3500w");

    assert.equal(
      filterProduct(product, parseProductQuery("fryer"), specSearch, ["equipment"]),
      false
    );
  });

  it("requires every product keyword to match", () => {
    const product = makeProduct();

    assert.equal(
      filterProduct(
        product,
        parseProductQuery("fryer stainless"),
        parseSpecQuery(""),
        ["equipment"]
      ),
      false
    );
  });

  it("matches product keywords from the Thai search index", () => {
    const product = makeProduct({ searchTextThai: "เตาแม่เหล็กไฟฟ้า หม้อไฟฟ้า" });

    assert.equal(
      filterProduct(
        product,
        parseProductQuery("เตาแม่เหล็กไฟฟ้า"),
        parseSpecQuery(""),
        ["equipment"]
      ),
      true
    );
  });
});

describe("sortProducts", () => {
  it("ranks by total stock plus incoming, then stock on a tie", () => {
    const products = [
      makeProduct({ goodCode: "SKU-1", totalStock: 5, incoming: 0 }),
      makeProduct({ goodCode: "SKU-2", totalStock: 3, incoming: 4 }),
      makeProduct({ goodCode: "SKU-3", totalStock: 6, incoming: 1 }),
    ];

    assert.deepEqual(products.sort(sortProducts).map(({ goodCode }) => goodCode), [
      "SKU-3",
      "SKU-2",
      "SKU-1",
    ]);
  });

  it("uses natural SKU ordering when both products have no stock", () => {
    const products = [makeProduct({ goodCode: "SKU-10" }), makeProduct({ goodCode: "SKU-2" })];

    assert.deepEqual(products.sort(sortProducts).map(({ goodCode }) => goodCode), [
      "SKU-2",
      "SKU-10",
    ]);
  });
});
