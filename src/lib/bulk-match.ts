import { Product } from "./types";

interface CodedProduct {
  goodId: number;
  goodCode: string;
}

const MEASUREMENT_TOKEN = /^\d+(?:\.\d+)?(?:mm|cm|m|kg|g|mg|l|ltr|ml|oz|w|kw|v|inch|in)(?:x\d+(?:\.\d+)?(?:mm|cm|m|kg|g|mg|l|ltr|ml|oz|w|kw|v|inch|in))*$/i;
const STOP_WORDS = new Set([
  "the", "and", "for", "with", "from", "product", "products", "item", "items",
  "เครื่อง", "สินค้า", "รุ่น", "แบบ", "พร้อม", "จำนวน", "ขนาด", "ใช้กับ",
]);

export function extractSkuCandidates(value: string) {
  const tokens = value.match(/[A-Za-z0-9]+(?:[-/.][A-Za-z0-9]+)*/g) || [];
  return [...new Set(tokens.filter((token) =>
    /[A-Za-z]/.test(token) && /\d/.test(token) && token.length >= 4 && !MEASUREMENT_TOKEN.test(token)
  ).map((token) => token.trim()))];
}

function normalizeKeyword(value: string) {
  return value.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function tokenizeKeywords(value: string) {
  return normalizeKeyword(value).split(/\s+/).filter((word) => word.length > 1 && !STOP_WORDS.has(word));
}

function meaningfulSpecs(value: string) {
  const text = normalizeKeyword(value);
  const specs = new Set<string>();
  const patterns: Array<[string, RegExp]> = [
    ["power", /\b(\d+(?:\.\d+)?)\s*(kw|kilowatts?|w|watts?)\b/gi],
    ["voltage", /\b(\d+(?:\.\d+)?)\s*(v|volts?)\b/gi],
    ["capacity", /\b(\d+(?:\.\d+)?)\s*(l|litres?|liters?|ltr|ml)\b/gi],
    ["dimension", /\b(\d+(?:\.\d+)?)\s*(mm|cm|inch|in)\b/gi],
    ["weight", /\b(\d+(?:\.\d+)?)\s*(kg)\b/gi],
    ["tanks", /\b(\d+)\s*(?:x\s*)?tanks?\b|\b(\d+)\s*tank\b/gi],
    ["baskets", /\b(\d+)\s*(?:x\s*)?baskets?\b|\b(\d+)\s*basket\b/gi],
  ];
  for (const [kind, pattern] of patterns) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text)) !== null) {
      const rawValue = match[1] || match[2];
      const rawUnit = match[2] && match[1] ? match[2] : "count";
      if (!rawValue) continue;
      const unit = rawUnit.startsWith("kilowatt") ? "kw"
        : rawUnit.startsWith("watt") ? "w"
          : rawUnit.startsWith("volt") ? "v"
            : rawUnit.startsWith("lit") || rawUnit === "ltr" ? "l"
              : rawUnit;
      const numericValue = Number(rawValue);
      const normalizedValue = unit === "kw" ? numericValue * 1000 : numericValue;
      specs.add(`${kind}:${normalizedValue}:${unit}`);
    }
  }
  return [...specs];
}

export interface RankedProduct<T extends Product = Product> {
  product: T;
  score: number;
  confidence: "high" | "medium" | "low";
  matchedKeywords: string[];
  conflictingSpecs: string[];
}

export function rankBulkMatchProducts<T extends Product>(
  source: { productQuery: string; billName?: string; specQuery?: string },
  products: T[],
): RankedProduct<T>[] {
  const query = [source.productQuery, source.billName].filter(Boolean).join(" ");
  const queryTokens = [...new Set(tokenizeKeywords(query))];
  const queryText = normalizeKeyword(`${query} ${source.specQuery || ""}`);
  const querySpecs = meaningfulSpecs(`${query} ${source.specQuery || ""}`);

  return products.map((product) => {
    const name = normalizeKeyword([product.goodName, product.title, product.brand, product.category1, product.category2, product.mainCategory, product.subCategory].join(" "));
    const fullText = normalizeKeyword([name, product.features, product.searchText, product.searchTextThai].join(" "));
    const matchedKeywords = queryTokens.filter((token) => fullText.includes(token));
    const nameMatches = queryTokens.filter((token) => name.includes(token));
    const keywordCoverage = queryTokens.length ? matchedKeywords.length / queryTokens.length : 0;
    const nameCoverage = queryTokens.length ? nameMatches.length / queryTokens.length : 0;
    const candidateSpecs = meaningfulSpecs(`${product.goodName} ${product.title} ${product.features}`);
    const matchedSpecs = querySpecs.filter((value) => candidateSpecs.includes(value));
    const conflictingSpecs = querySpecs.filter((value) => {
      const kind = value.split(":")[0];
      return candidateSpecs.some((candidate) => candidate.startsWith(`${kind}:`) && candidate !== value);
    });

    let score = keywordCoverage * 50 + nameCoverage * 30;
    if (queryText && name.includes(queryText)) score += 15;
    if (querySpecs.length) score += (matchedSpecs.length / querySpecs.length) * 24;
    score -= conflictingSpecs.length * 18;
    if (product.totalStock + product.incoming > 0) score += 1;
    score = Math.max(0, Math.min(100, Math.round(score)));

    return {
      product,
      score,
      confidence: (score >= 72 && conflictingSpecs.length === 0 ? "high" : score >= 48 && conflictingSpecs.length === 0 ? "medium" : "low") as RankedProduct<T>["confidence"],
      matchedKeywords,
      conflictingSpecs,
    };
  }).sort((a, b) => b.score - a.score || b.product.totalStock - a.product.totalStock || a.product.goodCode.localeCompare(b.product.goodCode, undefined, { numeric: true }));
}

export function rankCatalogSearchProducts<T extends Product>(query: string, products: T[]): T[] {
  const keywords = [...new Set(tokenizeKeywords(query))];
  if (!keywords.length) return products;

  return products
    .map((product) => {
      const primaryName = normalizeKeyword(`${product.goodName} ${product.title} ${product.category1} ${product.category2} ${product.mainCategory} ${product.subCategory}`);
      const fullText = normalizeKeyword(`${primaryName} ${product.features} ${product.searchText} ${product.searchTextThai}`);
      const primaryHits = keywords.filter((word) => primaryName.includes(word)).length;
      const allHits = keywords.filter((word) => fullText.includes(word)).length;
      return { product, primaryHits, allHits };
    })
    .sort((a, b) => b.primaryHits - a.primaryHits || b.allHits - a.allHits || b.product.totalStock - a.product.totalStock)
    .map(({ product }) => product);
}

export function findUniqueExactProductMatch<T extends CodedProduct>(
  identifiers: Array<string | undefined>,
  products: T[]
): T | null {
  const codes = new Set(
    identifiers
      .map((identifier) => identifier?.trim().toLocaleLowerCase() || "")
      .filter((identifier) => identifier && identifier !== "-" && identifier !== "#n/a")
  );
  const exactProducts = products
    .filter((product) => codes.has(product.goodCode.trim().toLocaleLowerCase()))
    .filter((product, index, all) => all.findIndex((candidate) => candidate.goodId === product.goodId) === index);

  return exactProducts.length === 1 ? exactProducts[0] : null;
}
