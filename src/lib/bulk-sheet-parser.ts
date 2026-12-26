export interface BulkSheetRow {
  id: string;
  sourceName: string;
  billName: string;
  sku: string;
  specQuery: string;
  quantity: number;
  sourceRowNumber?: number;
}

export interface ParsedBulkSheet {
  id: string;
  name: string;
  worksheetName: string;
  headerRow: number;
  template?: "supplier-quotation";
  imageColumn?: number;
  rows: BulkSheetRow[];
}

export type CellValue = string | number | boolean | Date | null | undefined;

const NAME_HEADERS = new Set([
  "product",
  "productname",
  "oseitem",
  "oseitemname",
  "name",
  "item",
  "itemname",
  "description",
  "รายการ",
  "สินค้า",
  "ชื่อสินค้า",
]);

const QUANTITY_HEADERS = new Set([
  "qty",
  "quantity",
  "amount",
  "total",
  "จำนวน",
]);

const SPEC_HEADERS = new Set([
  "spec",
  "skuspecification",
  "skuspec",
  "specification",
  "description",
  "attribute",
  "details",
  "detail",
  "รายละเอียด",
  "สเปก",
  "description/specification",
]);

const BILLNAME_HEADERS = new Set(["billname", "billingname", "billto", "suppliername"]);
const SKU_HEADERS = new Set(["sku", "productsku", "itemsku", "productcode", "itemcode", "goodcode", "ic"]);
const BILLNAME_SKU_HEADERS = new Set(["billnamesku"]);
const IMAGE_HEADERS = new Set(["image", "picture", "photo", "referenceimage", "equipmentimage", "รูปอุปกรณ์", "รูปภาพ", "รูปสินค้า"]);

function cleanCell(value: CellValue) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function normalizeHeader(value: CellValue) {
  return cleanCell(value)
    .toLowerCase()
    .replace(/[\s_.\-/]+/g, "")
    .replace(/[^a-z0-9\u0E00-\u0E7F]/g, "");
}

function findColumn(row: CellValue[], headers: Set<string>, excludedIndex = -1) {
  return row.findIndex(
    (cell, index) => index !== excludedIndex && headers.has(normalizeHeader(cell))
  );
}

function findHeader(rows: CellValue[][]) {
  let best: { index: number; name: number; billName: number; sku: number; quantity: number; spec: number; score: number } | null = null;

  const candidateRows = rows.slice(0, 30);
  for (let index = 0; index < candidateRows.length; index += 1) {
    const row = candidateRows[index];
    const nextRow = candidateRows[index + 1] || [];
    const hasDetailedQuantity = findColumn(nextRow, QUANTITY_HEADERS) >= 0;
    const hasDirectQuantity = findColumn(row, QUANTITY_HEADERS) >= 0;
    const name = findColumn(row, NAME_HEADERS);
    const billName = findColumn(row, BILLNAME_HEADERS);
    const combinedBillNameSku = findColumn(row, BILLNAME_SKU_HEADERS);
    const skuColumn = findColumn(row, SKU_HEADERS, billName);
    const sku = skuColumn >= 0 ? skuColumn : combinedBillNameSku;
    if (name < 0 && billName < 0 && sku < 0) continue;
    const lowerHeader = candidateRows[index + 1] || [];
    const quantity = findColumn(row, QUANTITY_HEADERS) >= 0
      ? findColumn(row, QUANTITY_HEADERS)
      : findColumn(lowerHeader, QUANTITY_HEADERS);
    if (quantity < 0) continue;
    const spec = row.findIndex((cell) => SPEC_HEADERS.has(normalizeHeader(cell)));
    // A header may use "Description" for both the customer item and its
    // specification. In that case, use the second occurrence as specification.
    const resolvedSpec = spec === name
      ? row.findIndex((cell, column) => column > name && SPEC_HEADERS.has(normalizeHeader(cell)))
      : spec;
    const score = Number(name >= 0) * 3 + Number(billName >= 0 || combinedBillNameSku >= 0) * 3 + Number(sku >= 0) * 3 + Number(quantity >= 0) * 2 + Number(resolvedSpec >= 0) + Number(hasDetailedQuantity) * 4;
    // Prefer the most complete header when workbooks repeat labels across merged header rows.
    // In tie cases, the lower row usually contains the actual column labels (for example QTY).
    if (!best || score >= best.score) best = {
      index: hasDetailedQuantity && !hasDirectQuantity ? index + 1 : index,
      name,
      billName: billName >= 0 ? billName : combinedBillNameSku,
      sku,
      quantity,
      spec: resolvedSpec,
      score,
    };
  }

  return best;
}

function findSupplierQuotationHeader(rows: CellValue[][]) {
  // This quotation template has customer columns on rows 1-2, then supplier
  // item columns on row 3. Detect it by the paired MODEL/DESCRIPTION headers.
  for (let index = 0; index < Math.min(rows.length, 10); index += 1) {
    const row = rows[index];
    const model = row.findIndex((cell) => normalizeHeader(cell) === "model");
    const supplierDescription = row.findIndex((cell, column) =>
      column > model && normalizeHeader(cell) === "description"
    );
    if (model < 0 || supplierDescription < 0) continue;

    const customerHeader = rows.slice(0, index).findIndex((candidate) =>
      candidate.some((cell) => normalizeHeader(cell) === "oseitem")
    );
    if (customerHeader < 0) continue;

    const customerColumns = rows[customerHeader];
    const description = customerColumns.findIndex((cell) => normalizeHeader(cell) === "description");
    // OSE ITEM is a section/category label in this template; DESCRIPTION is
    // the actual customer item name used for matching.
    const name = description;
    const qty = rows.slice(0, index).findIndex((candidate) =>
      candidate.some((cell) => normalizeHeader(cell) === "qty")
    );
    const quantityRow = qty >= 0 ? rows[qty] : [];
    const quantity = findColumn(quantityRow, QUANTITY_HEADERS);
    if (name < 0 || description < 0 || quantity < 0) continue;

    return {
      index: customerHeader,
      name,
      billName: -1,
      sku: model,
      quantity,
      spec: description,
      supplierRow: index,
    };
  }
  return null;
}

function isSectionRow(
  row: CellValue[],
  nameIndex: number,
  billNameIndex: number,
  skuIndex: number,
  quantityIndex: number,
  specIndex: number
) {
  const name = cleanCell(row[nameIndex]);
  const billName = billNameIndex >= 0 ? cleanCell(row[billNameIndex]) : "";
  const sku = skuIndex >= 0 ? cleanCell(row[skuIndex]) : "";
  const spec = specIndex >= 0 ? cleanCell(row[specIndex]) : "";
  const quantity = quantityIndex >= 0 ? cleanCell(row[quantityIndex]) : "";
  const populated = row.filter((cell) => cleanCell(cell)).length;
  return (!name && !billName && !sku && !spec) || (!quantity && populated === 1);
}

export function parseBulkSheet(name: string, rows: CellValue[][], includeSourceRowNumber = false): ParsedBulkSheet | null {
  const supplierHeader = findSupplierQuotationHeader(rows);
  const header = supplierHeader || findHeader(rows);
  if (!header) return null;

  const parsedRows = rows
    .slice(header.index + 1)
    .map((row, index) => ({ row, sourceRowNumber: header.index + index + 2 }))
    .filter(({ sourceRowNumber }) => !supplierHeader || sourceRowNumber - 1 > supplierHeader.supplierRow)
    .filter(({ row }) => supplierHeader
      ? Boolean(cleanCell(row[header.name]))
      : !isSectionRow(row, header.name, header.billName, header.sku, header.quantity, header.spec))
    .map(({ row, sourceRowNumber }, index): BulkSheetRow | null => {
      const nameValue = header.name >= 0 ? cleanCell(row[header.name]) : "";
      const billName = header.billName >= 0 ? cleanCell(row[header.billName]) : "";
      const rawSku = header.sku >= 0 ? cleanCell(row[header.sku]) : "";
      const sku = rawSku === "-" ? "" : rawSku;
      const specValue = header.spec >= 0 ? cleanCell(row[header.spec]) : "";
      const sourceName = nameValue || billName || sku || specValue;
      if (!sourceName || /^\d+(?:\.\d+)?$/.test(sourceName)) return null;

      const rawQuantity = header.quantity >= 0 ? Number(row[header.quantity]) : 1;
      const supplierSku = supplierHeader ? cleanCell(rows[sourceRowNumber - 1]?.[supplierHeader.sku]) : "";
      const finalSku = supplierHeader ? (supplierSku === "-" ? "" : supplierSku) : sku;
      return {
        id: String(index + 1),
        sourceName,
        billName,
        sku: finalSku,
        specQuery: specValue === "-" || specValue === "#N/A" ? "" : specValue && (header.spec !== header.name || specValue !== sourceName) ? specValue : "",
        quantity: Number.isFinite(rawQuantity) && rawQuantity > 0 ? rawQuantity : 1,
        ...(includeSourceRowNumber ? { sourceRowNumber } : {}),
      };
    })
    .filter((row): row is BulkSheetRow => Boolean(row));

  return {
    id: name.trim() || "Sheet",
    name: name.trim() || "Sheet",
    worksheetName: name,
    headerRow: header.index + 1,
    ...(supplierHeader ? { template: "supplier-quotation" as const } : {}),
    imageColumn: rows
      .slice(Math.max(0, header.index - 2), header.index + 1)
      .map((row) => findColumn(row, IMAGE_HEADERS))
      .find((column) => column >= 0),
    rows: parsedRows,
  };
}

export function parseBulkWorkbook(
  sheets: Array<{ name: string; rows: CellValue[][] }>,
  includeSourceRowNumber = false
): ParsedBulkSheet[] {
  return sheets
    .map((sheet, index) => {
      const parsed = parseBulkSheet(sheet.name, sheet.rows, includeSourceRowNumber);
      return parsed ? { ...parsed, id: `sheet-${index}` } : null;
    })
    .filter((sheet): sheet is ParsedBulkSheet => Boolean(sheet && sheet.rows.length));
}
