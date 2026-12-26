import { NextRequest, NextResponse } from "next/server";
import { attachSupplyDetails, searchProducts } from "@/lib/product-search";
import { ProductTypeFilter, SearchResult } from "@/lib/types";

export const dynamic = "force-dynamic";

const RESULT_PAGE_SIZE = 100;

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const productQuery = (searchParams.get("productQuery") || "").trim();
    const specQuery = (searchParams.get("specQuery") || "").trim();
    // No type selected means every type.
    const typesParam = searchParams.get("productTypes") || "equipment,other,spare";
    const inStockOnly = searchParams.get("inStockOnly") === "true";
    const brand = (searchParams.get("brand") || "").trim();
    const mainCategory = (searchParams.get("mainCategory") || "").trim();
    const subCategory = (searchParams.get("subCategory") || "").trim();
    const offset = Math.max(0, Number.parseInt(searchParams.get("offset") || "0", 10) || 0);
    const sortBy = searchParams.get("sortBy") || "stock-desc";
    const productTypes = typesParam
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean) as ProductTypeFilter[];

    const searchResult = await searchProducts({
      productQuery,
      specQuery,
      productTypes,
      inStockOnly,
      brand,
      mainCategory,
      subCategory,
      sortBy,
      offset,
      limit: RESULT_PAGE_SIZE,
    });
    const result = await attachSupplyDetails(searchResult);

    return NextResponse.json<SearchResult>(result, {
      headers: {
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unknown error";
    console.error("Search API error:", err);
    return NextResponse.json<SearchResult>(
      { count: 0, products: [], message },
      { status: 500 }
    );
  }
}
