import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseBulkSheet } from "./bulk-sheet-parser";

describe("parseBulkSheet", () => {
  it("detects a Thai header below a title row", () => {
    const result = parseBulkSheet("อุปกรณ์ครัว", [
      ["NCC"],
      ["NO.", "รายการ", "จำนวน"],
      [""],
      [1, "ชุดหัวบีบ", 3],
    ]);

    assert.equal(result?.headerRow, 2);
    assert.deepEqual(result?.rows, [
      { id: "1", sourceName: "ชุดหัวบีบ", billName: "", sku: "", specQuery: "", quantity: 3 },
    ]);
  });

  it("maps item, description, and qty columns", () => {
    const result = parseBulkSheet("Local", [
      ["KITCHEN ITEMS LOCAL"],
      ["NO", "ITEM", "DESCRIPTION", "PHOTO", "UNIT", "QTY"],
      [1, "APPAM PAN", "Steel", "", "pcs", 2],
    ]);

    assert.deepEqual(result?.rows, [
      { id: "1", sourceName: "APPAM PAN", billName: "", sku: "", specQuery: "Steel", quantity: 2 },
    ]);
  });

  it("detects the Thai equipment image column", () => {
    const result = parseBulkSheet("Equipment", [
      ["No.", "รูปอุปกรณ์", "ชื่อสินค้า", "จำนวน"],
      [1, "", "Food Processor", 1],
    ], true);

    assert.equal(result?.imageColumn, 1);
    assert.equal(result?.rows[0]?.sourceRowNumber, 2);
  });

  it("keeps a separate SKU and Description specification column", () => {
    const result = parseBulkSheet("Kitchen", [
      ["No.", "Description", "SKU", "Specification", "Qty"],
      [1, "Condiment Dispenser 6 Section Black", "NTS1-CD-06", "Condiment holder - 6 compartment - standard", 2],
    ]);

    assert.deepEqual(result?.rows, [
      {
        id: "1",
        sourceName: "Condiment Dispenser 6 Section Black",
        billName: "",
        sku: "NTS1-CD-06",
        specQuery: "Condiment holder - 6 compartment - standard",
        quantity: 2,
      },
    ]);
  });

  it("reads bill name, SKU, specification, and total from a quotation sheet", () => {
    const result = parseBulkSheet("Quotation", [
      ["The Cotton Room"],
      ["No.", "Description", "Bill name / sku", "Specification", "Total", "Total Price"],
      [1, "NTS", "NTS1-SNP330-CL", '"NTS" STORE\'N POUR H330 MM, CLEAR', 3, 0],
      [2, "PUJADAS", "PUJ1-291.130", "#N/A", 5, 0],
    ]);

    assert.deepEqual(result?.rows, [
      { id: "1", sourceName: "NTS", billName: "NTS1-SNP330-CL", sku: "NTS1-SNP330-CL", specQuery: '"NTS" STORE\'N POUR H330 MM, CLEAR', quantity: 3 },
      { id: "2", sourceName: "PUJADAS", billName: "PUJ1-291.130", sku: "PUJ1-291.130", specQuery: "", quantity: 5 },
    ]);
  });

  it("reads IC as a product code column", () => {
    const result = parseBulkSheet("Items", [
      ["Description", "IC", "Qty"],
      ["NTS1-SNP330-CL", "NTS1-SNP330-CL", 3],
    ]);

    assert.deepEqual(result?.rows, [
      { id: "1", sourceName: "NTS1-SNP330-CL", billName: "", sku: "NTS1-SNP330-CL", specQuery: "", quantity: 3 },
    ]);
  });

  it("reads OSE ITEM, Product Code, DESCRIPTION, and QTY from a quotation workbook", () => {
    const result = parseBulkSheet("Kitchen ของที่ยังขาด", [
      ["KITCHEN"],
      ["#", "SUPPLIER", "Product Code", "OSE ITEM", "DESCRIPTION", "PRICES BASED ON QUOTATIONS"],
      ["#", "SUPPLIER", "Product Code", "OSE ITEM", "DESCRIPTION", "QTY", "Seven Five", "Selected", "VALUE"],
      [3, "", "TP19H", "เครื่องวัดอุณหภูมิอาหาร Digital Food Thermometer", "ThermoPro", 6, "", 567, 3402],
      [6, "", "", "Infared laser thermometer -20 to +315", "", 1, "", 896, 896],
    ]);

    assert.equal(result?.headerRow, 3);
    assert.deepEqual(result?.rows, [
      {
        id: "1",
        sourceName: "เครื่องวัดอุณหภูมิอาหาร Digital Food Thermometer",
        billName: "",
        sku: "TP19H",
        specQuery: "ThermoPro",
        quantity: 6,
      },
      {
        id: "2",
        sourceName: "Infared laser thermometer -20 to +315",
        billName: "",
        sku: "",
        specQuery: "",
        quantity: 1,
      },
    ]);
  });

  it("reads OSE ITEM and QTY when they are the only product columns", () => {
    const result = parseBulkSheet("Kitchen", [
      ["KITCHEN"],
      ["#", "OSE ITEM", "PRICES BASED ON QUOTATIONS", "IMAGE", "COMMENTS"],
      ["#", "OSE ITEM", "QTY", "IMAGE", "COMMENTS"],
      [1, "Condiment Dispenser 6 Section Black", 2],
    ]);

    assert.deepEqual(result?.rows, [
      { id: "1", sourceName: "Condiment Dispenser 6 Section Black", billName: "", sku: "", specQuery: "", quantity: 2 },
    ]);
  });

  it("uses the lower detailed header row under a merged quotation heading", () => {
    const result = parseBulkSheet("Kitchen", [
      ["KITCHEN"],
      ["#", "OSE ITEM ", "PRICES BASED ON QUOTATIONS ", "IMAGE", "COMMENTS"],
      ["", "", "       QTY", "", ""],
      [1, "Condiment Dispenser 6 Section Black", 2, "", ""],
      [2, "ThermoPro TP19H", 6, "", ""],
    ]);

    assert.equal(result?.headerRow, 3);
    assert.deepEqual(result?.rows.map(({ sourceName, quantity }) => ({ sourceName, quantity })), [
      { sourceName: "Condiment Dispenser 6 Section Black", quantity: 2 },
      { sourceName: "ThermoPro TP19H", quantity: 6 },
    ]);
  });

  it("preserves the original worksheet name when display names are trimmed", () => {
    const result = parseBulkSheet(" Kitchen ", [
      ["#", "OSE ITEM", "QTY", "IMAGE"],
      [1, "Condiment Dispenser", 2, ""],
    ]);

    assert.equal(result?.name, "Kitchen");
    assert.equal(result?.worksheetName, " Kitchen ");
  });
});
