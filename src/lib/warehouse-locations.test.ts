import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getBranchCode, groupWarehouseLocations } from "./warehouse-locations";

describe("getBranchCode", () => {
  it("matches the Stock prefix used by Winspeed to the UI branch code", () => {
    assert.equal(getBranchCode("Stock NI"), "NI");
    assert.equal(getBranchCode("stock  04"), "04");
  });

  it("reads the branch from a reserved stock code", () => {
    assert.equal(getBranchCode("*NI จอง"), "NI");
    assert.equal(getBranchCode("*Charan จอง"), "Charan");
  });

  it("keeps an unrecognized stock code unchanged", () => {
    assert.equal(getBranchCode("Bangkok"), "Bangkok");
  });
});

describe("groupWarehouseLocations", () => {
  it("groups by product, orders by quantity, and drops empty locations", () => {
    const grouped = groupWarehouseLocations([
      { good_id: 1, stock_code: "Stock SH", inve_code: "sh", loca_code: "A1", remaqty: 2 },
      { good_id: 1, stock_code: "Stock NI", inve_code: "ni", loca_code: "B2", remaqty: "7.5" },
      { good_id: 1, stock_code: "Stock SM", inve_code: "sm", loca_code: "C3", remaqty: 0 },
      { good_id: 2, stock_code: "Stock PK", inve_code: "pk", loca_code: "D4", remaqty: -1 },
    ]);

    assert.deepEqual(grouped.get(1)?.map((location) => location.locaCode), ["B2", "A1"]);
    assert.equal(grouped.get(1)?.[0].quantity, 7.5);
    assert.equal(grouped.has(2), false);
  });

  it("lists available stock before larger reserved stock", () => {
    const grouped = groupWarehouseLocations([
      { good_id: 1, stock_code: "*NI จอง", inve_code: "ni", loca_code: "A1", remaqty: 50 },
      { good_id: 1, stock_code: "Stock SH", inve_code: "sh", loca_code: "B2", remaqty: 1 },
    ]);

    assert.deepEqual(
      grouped.get(1)?.map(({ locaCode, reserved }) => [locaCode, reserved]),
      [["B2", false], ["A1", true]]
    );
  });
});
