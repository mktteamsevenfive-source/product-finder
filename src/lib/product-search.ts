import { supabase } from "@/lib/supabase";
import { Product, ProductTypeFilter, SearchResult } from "@/lib/types";
import {
  filterProduct,
  getStatus,
  parseProductQuery,
  parseSpecQuery,
  sortProducts,
} from "@/lib/search-parser";
import { getBangkokToday, groupIncomingShipments } from "@/lib/incoming-shipments";
import { groupWarehouseLocations } from "@/lib/warehouse-locations";

const SELECT_COLUMNS = [
  "good_id",
  "good_code",
  "good_name",
  "good_market_name",
  "category",
  "unit_name",
  "price",
  "brand",
  "product_type",
  "power_type",
  "category1",
  "category2",
  "total_stock",
  "incoming",
  "url",
  "image",
  "title",
  "features",
  "features_and_specifications",
  "main_category",
  "sub_category",
  "stock_ni",
  "stock_sh",
  "stock_pk",
  "stock_sm",
  "stock_04",
  "now",
  "search_text",
].join(",");
const SELECT_COLUMNS_WITH_THAI = `${SELECT_COLUMNS},search_text_thai`;

let thaiSearchColumnAvailable: boolean | null = null;

const PAGE_SIZE = 500;
const SUPPLY_PAGE_SIZE = 1000;
const FACET_CACHE_TTL_MS = 5 * 60 * 1000;
const FACET_CACHE_MAX_ENTRIES = 100;

interface SearchFacets {
  availableBrands: string[];
  availableMainCategories: string[];
  availableSubCategories: string[];
  subCategoriesByMainCategory: Record<string, string[]>;
}

const facetCache = new Map<string, { promise: Promise<SearchFacets>; expiresAt: number }>();

const DB_PRODUCT_TYPE_MAP: Record<ProductTypeFilter, string[]> = {
  equipment: ["EQUIPMENT", "equipment"],
  spare: ["SPARE PARTS", "spare parts", "SPARE_PARTS"],
  other: [
    "GENERAL PRODUCT",
    "general product",
    "ACCESSORY",
    "accessory",
    "CONSUMABLE",
    "consumable",
    "เนเธเนเธ เธฒเธขเนเธ",
  ],
};

function mapProduct(row: Record<string, unknown>): Product {
  const goodName = String(row.good_name || row.title || "");
  return {
    goodId: Number(row.good_id || 0),
    goodCode: String(row.good_code || row.good_id || ""),
    goodName,
    goodMarketName: String(row.good_market_name || ""),
    category: String(row.category || ""),
    unitName: String(row.unit_name || ""),
    price: Number(row.price || 0),
    brand: String(row.brand || "SEVENFIVE"),
    productType: String(row.product_type || "EQUIPMENT"),
    powerType: String(row.power_type || ""),
    category1: String(row.category1 || row.main_category || ""),
    category2: String(row.category2 || row.sub_category || ""),
    totalStock: Number(row.total_stock || 0),
    incoming: Number(row.incoming || 0),
    url: String(
      row.url ||
        `https://www.sevenfive.co.th/search?q=${encodeURIComponent(
          String(row.title || "")
        )}`
    ),
    image: String(row.image || row.link_image || ""),
    title: String(row.title || row.good_name || ""),
    features: String(row.features || row.features_and_specifications || ""),
    mainCategory: String(row.main_category || ""),
    subCategory: String(row.sub_category || ""),
    stockNI: Number(row.stock_ni || 0),
    stockSH: Number(row.stock_sh || 0),
    stockPK: Number(row.stock_pk || 0),
    stockSM: Number(row.stock_sm || 0),
    stock04: Number(row.stock_04 || 0),
    now: String(row.now || ""),
    searchText: String(row.search_text || ""),
    searchTextThai: String(row.search_text_thai || ""),
    status: getStatus(goodName),
  };
}

type SearchDbQuery = {
  in: (column: string, values: string[]) => SearchDbQuery;
  or: (filters: string) => SearchDbQuery;
  eq: (column: string, value: string) => SearchDbQuery;
  ilike: (column: string, pattern: string) => SearchDbQuery;
  order: (column: string, options?: { ascending?: boolean }) => SearchDbQuery;
  range: (
    from: number,
    to: number
  ) => Promise<{
    data: unknown;
    error: { message: string } | null;
    count?: number | null;
  }>;
};

function applyDatabaseFilters(
  query: SearchDbQuery,
  {
    productTypes,
    inStockOnly,
    productWords,
    includeThai,
    brand,
    mainCategory,
    subCategory,
  }: {
    productTypes: ProductTypeFilter[];
    inStockOnly: boolean;
    productWords: string[];
    includeThai: boolean;
    brand: string;
    mainCategory: string;
    subCategory: string;
  }
) {
  let nextQuery = query;

  if (productTypes.length < 3) {
    const allowedDbTypes = productTypes.flatMap((type) => DB_PRODUCT_TYPE_MAP[type] || []);
    if (allowedDbTypes.length > 0) nextQuery = nextQuery.in("product_type", allowedDbTypes);
  }

  if (inStockOnly) nextQuery = nextQuery.or("total_stock.gt.0,incoming.gt.0");
  if (brand) nextQuery = nextQuery.ilike("brand", brand);
  if (mainCategory) nextQuery = nextQuery.eq("main_category", mainCategory);
  if (subCategory) nextQuery = nextQuery.eq("sub_category", subCategory);

  productWords.slice(0, 2).forEach((word) => {
    const safeWord = word.replace(/[(),]/g, "");
    if (!safeWord) return;
    nextQuery = includeThai
      ? nextQuery.or(`search_text.ilike.%${safeWord}%,search_text_thai.ilike.%${safeWord}%`)
      : nextQuery.ilike("search_text", `%${safeWord}%`);
  });

  return nextQuery;
}

function runSearchQuery({
  includeThai,
  productTypes,
  inStockOnly,
  productWords,
  brand,
  mainCategory = "",
  subCategory = "",
  count = undefined,
  columns = includeThai ? SELECT_COLUMNS_WITH_THAI : SELECT_COLUMNS,
}: {
  includeThai: boolean;
  productTypes: ProductTypeFilter[];
  inStockOnly: boolean;
  productWords: string[];
  brand: string;
  mainCategory?: string;
  subCategory?: string;
  count?: "exact";
  columns?: string;
}): SearchDbQuery {
  const query = supabase
    .from("products")
    .select(columns, { count }) as unknown as SearchDbQuery;

  return applyDatabaseFilters(query, {
    productTypes,
    inStockOnly,
    productWords,
    includeThai,
    brand,
    mainCategory,
    subCategory,
  });
}

async function getSearchFacets({
  includeThai,
  productTypes,
  inStockOnly,
  productWords,
}: {
  includeThai: boolean;
  productTypes: ProductTypeFilter[];
  inStockOnly: boolean;
  productWords: string[];
}): Promise<SearchFacets> {
  const cacheKey = JSON.stringify([
    includeThai,
    [...productTypes].sort(),
    inStockOnly,
    productWords,
  ]);
  const cached = facetCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    facetCache.delete(cacheKey);
    facetCache.set(cacheKey, cached);
    return cached.promise;
  }
  if (cached) facetCache.delete(cacheKey);

  const promise = (async () => {
    const brands = new Set<string>();
    const mainCategories = new Set<string>();
    const subCategories = new Set<string>();
    const subCategoriesByMainCategory = new Map<string, Set<string>>();
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const { data, error } = await runSearchQuery({
        includeThai,
        productTypes,
        inStockOnly,
        productWords,
        brand: "",
        columns: "brand,main_category,sub_category",
      })
        .order("good_id", { ascending: true })
        .range(offset, offset + PAGE_SIZE - 1);

      if (error) throw new Error(error.message);

      const rows = (data || []) as Record<string, unknown>[];
      for (const row of rows) {
        const brand = String(row.brand || "SEVENFIVE").trim().toUpperCase();
        const mainCategory = String(row.main_category || "").trim();
        const subCategory = String(row.sub_category || "").trim();
        if (brand) brands.add(brand);
        if (mainCategory) mainCategories.add(mainCategory);
        if (subCategory) {
          subCategories.add(subCategory);
          if (mainCategory) {
            const options = subCategoriesByMainCategory.get(mainCategory) || new Set<string>();
            options.add(subCategory);
            subCategoriesByMainCategory.set(mainCategory, options);
          }
        }
      }
      if (rows.length < PAGE_SIZE) break;
    }

    return {
      availableBrands: Array.from(brands).sort(),
      availableMainCategories: Array.from(mainCategories).sort((a, b) => a.localeCompare(b)),
      availableSubCategories: Array.from(subCategories).sort((a, b) => a.localeCompare(b)),
      subCategoriesByMainCategory: Object.fromEntries(
        Array.from(subCategoriesByMainCategory, ([category, options]) => [
          category,
          Array.from(options).sort((a, b) => a.localeCompare(b)),
        ])
      ),
    };
  })();

  facetCache.set(cacheKey, { promise, expiresAt: Date.now() + FACET_CACHE_TTL_MS });
  while (facetCache.size > FACET_CACHE_MAX_ENTRIES) {
    const oldestKey = facetCache.keys().next().value;
    if (oldestKey === undefined) break;
    facetCache.delete(oldestKey);
  }
  try {
    return await promise;
  } catch (error) {
    if (facetCache.get(cacheKey)?.promise === promise) facetCache.delete(cacheKey);
    throw error;
  }
}

function hasShortLatinToken(words: string[]) {
  return words.some((word) => /^[a-z0-9]+$/i.test(word) && word.length < 4);
}

function getQueryMatchRank(product: Product, query: string, words: string[]) {
  const normalizedQuery = query.toLocaleLowerCase().trim();
  const code = product.goodCode.toLocaleLowerCase();
  const name = `${product.goodName} ${product.title}`.toLocaleLowerCase();
  if (code === normalizedQuery) return 0;
  if (name.trim() === normalizedQuery) return 1;
  if (code.startsWith(normalizedQuery)) return 2;
  if (name.startsWith(normalizedQuery)) return 3;
  const hasWordBoundaryMatch = (value: string) => {
    const tokens: string[] = value.match(/[\p{L}\p{N}]+/gu) ?? [];
    return words.every((word) => tokens.includes(word.toLocaleLowerCase()));
  };
  if (hasWordBoundaryMatch(code)) return 4;
  if (hasWordBoundaryMatch(name)) return 5;
  if (code.includes(normalizedQuery)) return 6;
  if (name.includes(normalizedQuery)) return 7;
  return 8;
}

interface SearchProductsOptions {
  productQuery: string;
  specQuery?: string;
  productTypes: ProductTypeFilter[];
  inStockOnly?: boolean;
  brand?: string;
  mainCategory?: string;
  subCategory?: string;
  sortBy?: string;
  offset?: number;
  limit?: number;
}

export async function searchProducts({
  productQuery,
  specQuery = "",
  productTypes,
  inStockOnly = false,
  brand = "",
  mainCategory = "",
  subCategory = "",
  sortBy = "stock-desc",
  offset = 0,
  limit = 100,
}: SearchProductsOptions): Promise<SearchResult> {
  const startTime = Date.now();
  const cleanProductQuery = productQuery.trim();
  const normalizedBrand = brand.trim().toLowerCase();
  const normalizedMainCategory = mainCategory.trim();
  const normalizedSubCategory = subCategory.trim();

  if (!cleanProductQuery) {
    return { count: 0, products: [], message: "Please enter a product name." };
  }

  if (!productTypes.length) {
    return {
      count: 0,
      products: [],
      message: "Please select at least one Product Type.",
    };
  }

  const productSearch = parseProductQuery(cleanProductQuery);
  const specSearch = parseSpecQuery(specQuery.trim());
  const canUseDatabasePagination =
    !specQuery.trim() &&
    productSearch.words.length <= 2 &&
    sortBy === "stock-desc";

  if (canUseDatabasePagination) {
    const runFastPageQuery = (includeThai: boolean) =>
      runSearchQuery({
        includeThai,
        productTypes,
        inStockOnly,
        productWords: productSearch.words,
        brand: normalizedBrand,
        mainCategory: normalizedMainCategory,
        subCategory: normalizedSubCategory,
        count: "exact",
      })
        .order("total_stock", { ascending: false })
        .order("incoming", { ascending: false })
        .order("good_id", { ascending: true })
        .range(offset, offset + limit - 1);

    let includeThai = thaiSearchColumnAvailable !== false;
    let { data: page, error, count } = await runFastPageQuery(includeThai);

    if (error && includeThai && error.message.includes("search_text_thai")) {
      thaiSearchColumnAvailable = false;
      includeThai = false;
      ({ data: page, error, count } = await runFastPageQuery(false));
    } else if (!error && includeThai) {
      thaiSearchColumnAvailable = true;
    }

    if (error) throw new Error(error.message);

    const products = ((page || []) as unknown as Record<string, unknown>[]).map(mapProduct);
    if (hasShortLatinToken(productSearch.words)) {
      products.sort((a, b) =>
        getQueryMatchRank(a, cleanProductQuery, productSearch.words) -
          getQueryMatchRank(b, cleanProductQuery, productSearch.words) ||
        sortProducts(a, b)
      );
    }
    // Facets describe the whole base search; reuse them across page and filter changes.
    const facets = await getSearchFacets({
      includeThai,
      productTypes,
      inStockOnly,
      productWords: productSearch.words,
    });
    const totalCount = count || 0;

    return {
      count: products.length,
      totalCount,
      ...facets,
      products,
      message: totalCount === 0 ? "0 products found" : undefined,
      executionTimeMs: Date.now() - startTime,
    };
  }

  let candidateCount = 0;
  const matchedProducts: Product[] = [];

  for (let pageOffset = 0; ; pageOffset += PAGE_SIZE) {
    const runPageQuery = (includeThai: boolean) => {
      return runSearchQuery({
        includeThai,
        productTypes,
        inStockOnly,
        productWords: productSearch.words,
        brand: "",
      })
        .order("total_stock", { ascending: false })
        .order("incoming", { ascending: false })
        .order("good_id", { ascending: true })
        .range(pageOffset, pageOffset + PAGE_SIZE - 1);
    };

    let includeThai = thaiSearchColumnAvailable !== false;
    let { data: page, error } = await runPageQuery(includeThai);

    if (error && includeThai && error.message.includes("search_text_thai")) {
      thaiSearchColumnAvailable = false;
      includeThai = false;
      ({ data: page, error } = await runPageQuery(false));
    } else if (!error && includeThai) {
      thaiSearchColumnAvailable = true;
    }

    if (error) throw new Error(error.message);

    const pageRecords = (page || []) as unknown as Record<string, unknown>[];
    candidateCount += pageRecords.length;

    const pageMatches = pageRecords
      .map(mapProduct)
      .filter((product) => filterProduct(product, productSearch, specSearch, productTypes));

    matchedProducts.push(
      ...(inStockOnly
        ? pageMatches.filter((product) => product.totalStock > 0 || product.incoming > 0)
        : pageMatches)
    );

    if (pageRecords.length < PAGE_SIZE) break;
  }

  if (candidateCount === 0) {
    return {
      count: 0,
      totalCount: 0,
      availableBrands: [],
      availableMainCategories: [],
      availableSubCategories: [],
      subCategoriesByMainCategory: {},
      products: [],
      message: "0 products found",
      executionTimeMs: Date.now() - startTime,
    };
  }

  const availableBrands = Array.from(
    new Set(matchedProducts.map((product) => product.brand.trim().toUpperCase()).filter(Boolean))
  ).sort();
  const availableMainCategories = Array.from(new Set(matchedProducts.map((product) => product.mainCategory.trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b));
  const availableSubCategories = Array.from(new Set(matchedProducts.map((product) => product.subCategory.trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b));
  const subCategoriesByMainCategory = matchedProducts.reduce<Record<string, Set<string>>>(
    (grouped, product) => {
      const mainCategory = product.mainCategory.trim();
      const subCategory = product.subCategory.trim();
      if (!mainCategory || !subCategory) return grouped;
      grouped[mainCategory] ??= new Set<string>();
      grouped[mainCategory].add(subCategory);
      return grouped;
    },
    {}
  );
  const filteredProducts = normalizedBrand
    ? matchedProducts.filter((product) => product.brand.trim().toLowerCase() === normalizedBrand)
    : matchedProducts;
  const categoryFilteredProducts = filteredProducts.filter((product) =>
    (!normalizedMainCategory || product.mainCategory.trim() === normalizedMainCategory) &&
    (!normalizedSubCategory || product.subCategory.trim() === normalizedSubCategory)
  );

  categoryFilteredProducts.sort((a, b) => {
    if (sortBy === "stock-desc" && hasShortLatinToken(productSearch.words)) {
      const relevanceDifference =
        getQueryMatchRank(a, cleanProductQuery, productSearch.words) -
        getQueryMatchRank(b, cleanProductQuery, productSearch.words);
      if (relevanceDifference) return relevanceDifference;
    }
    if (sortBy === "search-relevance") {
      const query = cleanProductQuery.toLocaleLowerCase();
      const rank = (product: Product) => {
        const code = product.goodCode.toLocaleLowerCase();
        const name = `${product.title} ${product.goodName}`.toLocaleLowerCase();
        if (code === query) return 0;
        if (code.startsWith(query)) return 1;
        if (name.startsWith(query)) return 2;
        if (code.includes(query)) return 3;
        if (name.includes(query)) return 4;
        return 5;
      };
      const rankDifference = rank(a) - rank(b);
      if (rankDifference) return rankDifference;
    }
    if (sortBy === "price-asc") return a.price - b.price;
    if (sortBy === "price-desc") return b.price - a.price;
    if (sortBy === "sku-asc") {
      return a.goodCode.localeCompare(b.goodCode, undefined, {
        numeric: true,
        sensitivity: "base",
      });
    }
    return sortProducts(a, b);
  });

  const totalCount = categoryFilteredProducts.length;
  const products = categoryFilteredProducts.slice(offset, offset + limit);

  return {
    count: products.length,
    totalCount,
    availableBrands,
    availableMainCategories,
    availableSubCategories,
    subCategoriesByMainCategory: Object.fromEntries(
      Object.entries(subCategoriesByMainCategory).map(([category, options]) => [
        category,
        Array.from(options).sort((a, b) => a.localeCompare(b)),
      ])
    ),
    products,
    executionTimeMs: Date.now() - startTime,
  };
}

// Main-line SKUs look like "TAC1-A1613"; "XXX2-" codes are spare parts.
const FEATURED_CODE_PATTERN = "___1-%";
const FEATURED_WINDOWS = 5;
const FEATURED_BOUNDS_TTL_MS = 60 * 60 * 1000;

let featuredIdBounds: { promise: Promise<{ min: number; max: number }>; expiresAt: number } | null = null;

function featuredQuery(columns: string) {
  return supabase
    .from("products")
    .select(columns)
    .like("good_code", FEATURED_CODE_PATTERN)
    .gt("image", "");
}

async function loadFeaturedIdBounds() {
  const [lowest, highest] = await Promise.all([
    featuredQuery("good_id").order("good_id", { ascending: true }).limit(1),
    // The top 1% of ids are sparse outliers; skip them so random windows land on real rows.
    featuredQuery("good_id").order("good_id", { ascending: false }).range(100, 100),
  ]);
  if (lowest.error) throw new Error(lowest.error.message);
  if (highest.error) throw new Error(highest.error.message);
  const min = Number((lowest.data as unknown as Record<string, unknown>[])[0]?.good_id || 0);
  const max = Number((highest.data as unknown as Record<string, unknown>[])[0]?.good_id || min);
  return { min, max: Math.max(min, max) };
}

function getFeaturedIdBounds() {
  if (!featuredIdBounds || featuredIdBounds.expiresAt <= Date.now()) {
    const promise = loadFeaturedIdBounds();
    featuredIdBounds = { promise, expiresAt: Date.now() + FEATURED_BOUNDS_TTL_MS };
    promise.catch(() => {
      if (featuredIdBounds?.promise === promise) featuredIdBounds = null;
    });
  }
  return featuredIdBounds.promise;
}

/**
 * Random main-line products with images for the empty home page. Offsets deep
 * into the filtered set time out, so this reads short good_id windows from
 * random starting points instead.
 */
export async function getFeaturedProducts(limit = 100): Promise<SearchResult> {
  const startTime = Date.now();
  const { min, max } = await getFeaturedIdBounds();
  const windowSize = Math.ceil((limit * 1.5) / FEATURED_WINDOWS);
  const starts = Array.from({ length: FEATURED_WINDOWS }, () =>
    Math.floor(min + Math.random() * (max - min + 1))
  );
  const pages = await Promise.all(
    [min, ...starts].map(async (start) => {
      const { data, error } = await featuredQuery(SELECT_COLUMNS)
        .gte("good_id", start)
        .order("good_id", { ascending: true })
        .limit(windowSize);
      if (error) throw new Error(error.message);
      return (data || []) as unknown as Record<string, unknown>[];
    })
  );

  const shuffle = (items: Product[]) => {
    for (let i = items.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
  };
  const byId = new Map<number, Product>();
  const addRows = (rows: Record<string, unknown>[]) => {
    for (const product of shuffle(rows.map(mapProduct))) {
      if (byId.size >= limit) return;
      if (!byId.has(product.goodId)) byId.set(product.goodId, product);
    }
  };
  addRows(pages.slice(1).flat());
  // The window at `min` only tops up when random windows overlap or run short.
  addRows(pages[0]);
  const picked = shuffle(Array.from(byId.values()));

  return {
    count: picked.length,
    totalCount: picked.length,
    products: picked,
    executionTimeMs: Date.now() - startTime,
  };
}

/**
 * Reads every page of a supplementary table. These details only enrich a
 * result, so a failure logs and returns no rows instead of failing the search.
 */
async function readSupplyRows(
  table: string,
  readPage: (from: number, to: number) => PromiseLike<{
    data: unknown[] | null;
    error: { message: string } | null;
  }>
) {
  const rows: Record<string, unknown>[] = [];
  // Supabase silently caps a response at 1,000 rows, and one product can hold dozens.
  for (let from = 0; ; from += SUPPLY_PAGE_SIZE) {
    const { data, error } = await readPage(from, from + SUPPLY_PAGE_SIZE - 1);
    if (error) {
      console.error(`${table} lookup failed:`, error);
      return [];
    }
    const page = (data || []) as Record<string, unknown>[];
    rows.push(...page);
    if (page.length < SUPPLY_PAGE_SIZE) return rows;
  }
}

/** Adds warehouse locations and shipments on the way to one page of products. */
export async function attachSupplyDetails(result: SearchResult): Promise<SearchResult> {
  if (!result.products.length) return result;

  const goodIds = result.products.map((product) => product.goodId);
  const incomingCodes = result.products
    .filter((product) => product.incoming > 0)
    .map((product) => product.goodCode);

  const [locationRows, shipmentRows] = await Promise.all([
    readSupplyRows("warehouse_locations", (from, to) =>
      supabase
        .from("warehouse_locations")
        .select("id,good_id,stock_code,inve_code,loca_code,remaqty")
        .in("good_id", goodIds)
        .order("id", { ascending: true })
        .range(from, to)
    ),
    incomingCodes.length
      ? readSupplyRows("incoming_shipments", (from, to) =>
          supabase
            .from("incoming_shipments")
            // "*" so a deploy still works before the sync adds a new column.
            .select("*")
            .in("good_code", incomingCodes)
            .order("sheet_row", { ascending: true })
            .range(from, to)
        )
      : [],
  ]);

  const locationsById = groupWarehouseLocations(locationRows);
  const shipmentsByCode = groupIncomingShipments(shipmentRows, getBangkokToday());
  return {
    ...result,
    products: result.products.map((product) => ({
      ...product,
      locations: locationsById.get(product.goodId) ?? [],
      shipments: shipmentsByCode.get(product.goodCode) ?? [],
    })),
  };
}

export async function findProductsByExactCode(code: string): Promise<Product[]> {
  const cleanCode = code.trim();
  if (!cleanCode) return [];

  const { data, error } = await supabase
    .from("products")
    .select(SELECT_COLUMNS)
    .eq("good_code", cleanCode)
    .limit(2);

  if (error) throw new Error(error.message);
  return ((data || []) as unknown as Record<string, unknown>[]).map(mapProduct);
}
