import { NextResponse } from "next/server";
import { attachSupplyDetails, getFeaturedProducts } from "@/lib/product-search";
import { SearchResult } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const result = await attachSupplyDetails(await getFeaturedProducts(100));
    return NextResponse.json<SearchResult>(result, {
      headers: {
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unknown error";
    console.error("Featured API error:", err);
    return NextResponse.json<SearchResult>(
      { count: 0, products: [], message },
      { status: 500 }
    );
  }
}
