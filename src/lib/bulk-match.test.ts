import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { findUniqueExactProductMatch, rankBulkMatchProducts, rankCatalogSearchProducts } from "./bulk-match";
import { Product } from "./types";

describe("findUniqueExactProductMatch", () => {
  it("selects the sole exact product code match", () => {
    const exact = { goodId: 1, goodCode: "NTS1-SNP330-CL" };
    const products = [
      { goodId: 2, goodCode: "OTHER-1" },
      exact,
    ];

    assert.equal(
      findUniqueExactProductMatch(["NTS1-SNP330-CL"], products),
      exact
    );
  });

  it("leaves fuzzy or duplicate code matches unselected", () => {
    assert.equal(
      findUniqueExactProductMatch(["NTS1-SNP330-CL"], [
        { goodId: 1, goodCode: "NTS1-SNP330-CL-ALT" },
      ]),
      null
    );
    assert.equal(
      findUniqueExactProductMatch(["NTS1-SNP330-CL"], [
        { goodId: 1, goodCode: "NTS1-SNP330-CL" },
        { goodId: 2, goodCode: "NTS1-SNP330-CL" },
      ]),
      null
    );
  });
});

describe("rankBulkMatchProducts", () => {
  const product = (goodId: number, goodName: string, features = ""): Product => ({
    goodId, goodCode: `SKU-${goodId}`, goodName, title: goodName, features,
    price: 100, brand: "ACME", productType: "EQUIPMENT", powerType: "", url: "", image: "",
    category1: "Equipment", category2: "", mainCategory: "", subCategory: "",
    totalStock: 0, incoming: 0, stockNI: 0, stockSH: 0, stockPK: 0, stockSM: 0, stock04: 0, now: "",
    searchText: `${goodName} ${features}`, searchTextThai: "",
  });

  it("ranks products with more matching name keywords ahead of partial matches", () => {
    const ranked = rankBulkMatchProducts({ productQuery: "electric fryer double basket" }, [
      product(1, "Electric fryer single basket"),
      product(2, "Electric double basket fryer"),
    ]);
    assert.equal(ranked[0].product.goodId, 2);
    assert.ok(ranked[0].score > ranked[1].score);
  });

  it("flags conflicting measurements and avoids high confidence", () => {
    const ranked = rankBulkMatchProducts({ productQuery: "fryer 6kw" }, [
      product(1, "Fryer 6kw"),
      product(2, "Fryer 9kw"),
    ]);
    assert.equal(ranked[0].product.goodId, 1);
    assert.deepEqual(ranked[1].conflictingSpecs, ["power:6000:kw"]);
    assert.notEqual(ranked[1].confidence, "high");
  });

  it("does not treat 19L as an exact match for 9L or tank counts as capacity", () => {
    const ranked = rankBulkMatchProducts({ productQuery: "electric fryer 2 tanks 9L" }, [
      product(1, "Electric fryer 2 tanks x 9L"),
      product(2, "Electric fryer 2 tanks x 19L"),
    ]);
    assert.equal(ranked[0].product.goodId, 1);
    assert.ok(ranked[1].conflictingSpecs.includes("capacity:9:l"));
  });

  it("keeps all search-text matches but ranks name matches first", () => {
    const matches = rankCatalogSearchProducts("mixing bowl", [
      product(1, "Stainless steel mixing bowl"),
      product(2, "Water jug 32oz", "Commonly used when preparing ingredients in mixing bowls"),
      product(3, "Vegetable dish"),
    ]);
    assert.deepEqual(matches.map((item) => item.goodId), [1, 2, 3]);
  });
});
