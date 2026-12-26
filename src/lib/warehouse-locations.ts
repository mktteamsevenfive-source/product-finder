import { WarehouseLocation } from "@/lib/types";

/** Product cards show this many locations; the modal lists the rest. */
export const CARD_LOCATION_LIMIT = 2;

/** Winspeed marks stock held for a customer as "*NI จอง". */
export function isReservedStock(stockCode: string) {
  return stockCode.includes("จอง");
}

/** "Stock NI" and "*NI จอง" are the same branch the UI labels "NI". */
export function getBranchCode(stockCode: string) {
  const branch = stockCode
    .replace(/^\*/, "")
    .replace(/^stock\s+/i, "")
    .replace(/\s*จอง$/, "")
    .trim();
  return branch || stockCode;
}

/**
 * Groups rows by product, dropping empty bins so staff are never sent to a
 * location with nothing left. Available stock comes before reserved stock,
 * then the fullest location first.
 */
export function groupWarehouseLocations(rows: Record<string, unknown>[]) {
  const byGoodId = new Map<number, WarehouseLocation[]>();
  for (const row of rows) {
    const quantity = Number(row.remaqty || 0);
    if (quantity <= 0) continue;
    const goodId = Number(row.good_id);
    const locations = byGoodId.get(goodId) ?? [];
    const stockCode = String(row.stock_code || "");
    locations.push({
      stockCode,
      inveCode: String(row.inve_code || ""),
      locaCode: String(row.loca_code || ""),
      quantity,
      reserved: isReservedStock(stockCode),
    });
    byGoodId.set(goodId, locations);
  }
  for (const locations of byGoodId.values()) {
    locations.sort(
      (a, b) => Number(a.reserved) - Number(b.reserved) || b.quantity - a.quantity
    );
  }
  return byGoodId;
}
