import { loadEnvConfig } from "@next/env";
import { createClient } from "@supabase/supabase-js";
import ExcelJS from "exceljs";

loadEnvConfig(process.cwd());

const sourcePath = process.argv[2];
if (!sourcePath) {
  throw new Error("Usage: npx tsx scripts/backfill-search-index.ts <workbook.xlsx>");
}

function requiredEnv(name: "SUPABASE_URL" | "SUPABASE_KEY"): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required in .env`);
  return value;
}

const supabaseUrl = requiredEnv("SUPABASE_URL");
const supabaseKey = requiredEnv("SUPABASE_KEY");

function text(value: ExcelJS.CellValue): string {
  if (value == null) return "";
  if (typeof value === "object") {
    if ("text" in value) return String(value.text).trim();
    if ("result" in value) return String(value.result ?? "").trim();
  }
  return String(value).trim();
}

async function main() {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(sourcePath);

  const sheet = workbook.getWorksheet("search_index");
  if (!sheet) throw new Error('Worksheet "search_index" was not found');

  const headers = new Map<string, number>();
  sheet.getRow(1).eachCell((cell, column) => {
    headers.set(text(cell.value).toLowerCase(), column);
  });

  const goodIdColumn = headers.get("goodid");
  const searchTextColumn = headers.get("searchtext");
  const searchTextThaiColumn = headers.get("searchtext_thai");
  if (!goodIdColumn || !searchTextColumn || !searchTextThaiColumn) {
    throw new Error("Expected GoodID, SearchText, and SearchText_Thai columns");
  }

  const sourceRows = new Map<number, { search_text: string; search_text_thai: string }>();
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const goodId = Number(text(row.getCell(goodIdColumn).value));
    const searchText = text(row.getCell(searchTextColumn).value).toLowerCase();
    const searchTextThai = text(row.getCell(searchTextThaiColumn).value).toLowerCase();
    if (Number.isSafeInteger(goodId) && goodId > 0 && searchTextThai) {
      sourceRows.set(goodId, { search_text: searchText, search_text_thai: searchTextThai });
    }
  });

  const supabase = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const existingIds = new Set<number>();
  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from("products")
      .select("good_id")
      .order("good_id")
      .range(from, from + pageSize - 1);
    if (error) throw error;
    for (const row of data) existingIds.add(Number(row.good_id));
    if (data.length < pageSize) break;
  }

  const updates = [...sourceRows.entries()]
    .filter(([goodId]) => existingIds.has(goodId))
    .map(([good_id, values]) => ({ good_id, ...values }));

  console.log(
    `Source rows with Thai text: ${sourceRows.size}; existing products: ${existingIds.size}; updates: ${updates.length}`,
  );

  const batchSize = 100;
  for (let index = 0; index < updates.length; index += batchSize) {
    const batch = updates.slice(index, index + batchSize);
    let lastError: unknown;
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const { error } = await supabase
        .from("products")
        .upsert(batch, { onConflict: "good_id", ignoreDuplicates: false });
      if (!error) {
        lastError = undefined;
        break;
      }
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
    }
    if (lastError) throw lastError;
    console.log(`Updated ${Math.min(index + batchSize, updates.length)}/${updates.length}`);
  }

  const { count, error } = await supabase
    .from("products")
    .select("good_id", { count: "planned", head: true })
    .not("search_text_thai", "is", null)
    .neq("search_text_thai", "");
  if (error) throw error;
  console.log(`Estimated products with Thai search text: ${count ?? 0}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
