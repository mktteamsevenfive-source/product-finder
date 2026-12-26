import { NextRequest, NextResponse } from "next/server";
import { findProductsByExactCode, searchProducts } from "@/lib/product-search";
import { ProductTypeFilter } from "@/lib/types";
import { extractSkuCandidates, rankBulkMatchProducts } from "@/lib/bulk-match";

export const dynamic = "force-dynamic";

interface BulkMatchItem {
  id?: string;
  productQuery: string;
  billName?: string;
  sku?: string;
  verifyExistingSku?: boolean;
  specQuery?: string;
  quantity?: number;
}

const DEFAULT_TYPES: ProductTypeFilter[] = ["equipment", "other", "spare"];
const MAX_ITEMS = 150;
const MAX_MATCHES = 8;
const CONCURRENCY = 4;

async function runLimited<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function run() {
    for (;;) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

function compactQuery(value: string) {
  const words = value
    .replace(/[()\[\],;:]/g, " ")
    .split(/\s+/)
    .map((word) => word.trim())
    .filter((word) => word && !/^\d+(?:\.\d+)?$/.test(word));
  return words.slice(0, 4).join(" ") || value;
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      items?: BulkMatchItem[];
      productTypes?: ProductTypeFilter[];
      inStockOnly?: boolean;
      brand?: string;
    };

    const items = (body.items || [])
      .map((item, index) => ({
        id: item.id || String(index + 1),
        productQuery: String(item.productQuery || "").trim(),
        billName: String(item.billName || "").trim(),
        sku: String(item.sku || "").trim(),
        verifyExistingSku: Boolean(item.verifyExistingSku),
        specQuery: String(item.specQuery || "").trim(),
        quantity: Number(item.quantity || 1) || 1,
      }))
      .filter((item) => item.productQuery || item.billName || item.sku);

    if (!items.length) {
      return NextResponse.json(
        { message: "No product rows found.", results: [] },
        { status: 400 }
      );
    }

    if (items.length > MAX_ITEMS) {
      return NextResponse.json(
        { message: `Please upload ${MAX_ITEMS} rows or fewer per batch.` },
        { status: 400 }
      );
    }

    const productTypes = body.productTypes?.length ? body.productTypes : DEFAULT_TYPES;
    const startedAt = Date.now();
    const exactSkuCache = new Map<string, ReturnType<typeof findProductsByExactCode>>();
    const keywordSearchCache = new Map<string, ReturnType<typeof searchProducts>>();
    const results = await runLimited(items, CONCURRENCY, async (item) => {
      try {
        const skuCandidates = item.verifyExistingSku
          ? [item.sku].filter(Boolean)
          : [...new Set([item.sku, ...extractSkuCandidates(item.productQuery), ...extractSkuCandidates(item.billName)].filter(Boolean))];
        const skuProducts = [] as Awaited<ReturnType<typeof searchProducts>>["products"];
        let exactSku = null as (typeof skuProducts)[number] | null;
        for (const sku of skuCandidates) {
          let lookup = exactSkuCache.get(sku);
          if (!lookup) {
            lookup = findProductsByExactCode(sku);
            exactSkuCache.set(sku, lookup);
          }
          const skuMatches = await lookup;
          skuProducts.push(...skuMatches);
          exactSku = skuMatches.find((product) => product.goodCode.trim().toLocaleLowerCase() === sku.toLocaleLowerCase()) || null;
          if (exactSku) break;
        }
        const fallbackQuery = [item.billName, item.productQuery, item.sku]
          .filter(Boolean)
          .join(" ");
        let fallbackSearch: Awaited<ReturnType<typeof searchProducts>> | null = null;
        if (!exactSku && !item.verifyExistingSku && fallbackQuery) {
          const productQuery = compactQuery(item.billName ? `${item.billName} ${item.productQuery}` : item.productQuery || item.billName);
          const specQuery = item.specQuery || "";
          const cacheKey = JSON.stringify([productQuery, specQuery, productTypes, Boolean(body.inStockOnly), body.brand || ""]);
          let lookup = keywordSearchCache.get(cacheKey);
          if (!lookup) {
            lookup = searchProducts({
              productQuery,
              specQuery,
              productTypes,
              inStockOnly: Boolean(body.inStockOnly),
              brand: body.brand || "",
              sortBy: "search-relevance",
              limit: MAX_MATCHES,
            });
            keywordSearchCache.set(cacheKey, lookup);
          }
          fallbackSearch = await lookup;
        }
        const candidates = item.verifyExistingSku
          ? exactSku ? [exactSku] : []
          : exactSku
          ? [exactSku]
          : [...skuProducts, ...(fallbackSearch?.products || [])]
              .filter((product, index, all) => all.findIndex((candidate) => candidate.goodId === product.goodId) === index)
        const ranked = rankBulkMatchProducts(item, candidates);
        const matches = item.verifyExistingSku
          ? exactSku ? [exactSku] : []
          : exactSku ? [exactSku] : ranked.slice(0, MAX_MATCHES).map((entry) => entry.product);
        const topRank = ranked[0];
        return {
          ...item,
          matches,
          autoMatchedGoodId: exactSku?.goodId ?? (topRank?.confidence === "high" ? topRank.product.goodId : null),
          matchScores: ranked.slice(0, MAX_MATCHES).map(({ product, score, confidence, matchedKeywords, conflictingSpecs }) => ({ goodId: product.goodId, score, confidence, matchedKeywords, conflictingSpecs })),
          totalCount: exactSku ? 1 : skuProducts.length + (fallbackSearch?.totalCount || 0),
        };
      } catch (error: unknown) {
        console.warn(`Bulk match skipped row ${item.id}:`, error);
        return {
          ...item,
          matches: [],
          totalCount: 0,
          error: error instanceof Error ? error.message : "Search failed",
        };
      }
    });

    return NextResponse.json({
      count: results.length,
      executionTimeMs: Date.now() - startedAt,
      results,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unknown error";
    console.error("Bulk match API error:", err);
    return NextResponse.json({ message, results: [] }, { status: 500 });
  }
}
