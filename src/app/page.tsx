"use client";

import React, { startTransition, useState, useEffect, useCallback, useRef, useMemo } from "react";
import { Header } from "@/components/Header";
import { SearchPanel, ViewMode, SortOption } from "@/components/SearchPanel";
import { ProductCard } from "@/components/ProductCard";
import { ProductTable } from "@/components/ProductTable";
import { ProductModal } from "@/components/ProductModal";
import { Product, ProductTypeFilter, SearchResult } from "@/lib/types";
import { fetchWithAuthRetry, getCurrentUser } from "@/lib/client-auth";
import { msg, useI18n, type Message } from "@/lib/i18n";
import { PackageSearch, Zap, ChevronLeft, ChevronRight } from "lucide-react";

const PAGE_SIZE = 100;

function getPageNumbers(current: number, total: number): (number | "...")[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = new Set<number>([1, total, current, current - 1, current + 1]);
  const sorted = Array.from(pages)
    .filter((p) => p >= 1 && p <= total)
    .sort((a, b) => a - b);
  const result: (number | "...")[] = [];
  sorted.forEach((p, idx) => {
    if (idx > 0 && p - sorted[idx - 1] > 1) result.push("...");
    result.push(p);
  });
  return result;
}

export default function HomePage() {
  const { lang, t, render } = useI18n();
  const numberLocale = lang === "th" ? "th-TH" : "en-US";
  const [productQuery, setProductQuery] = useState("");
  const [specQuery, setSpecQuery] = useState("");
  const [productTypes, setProductTypes] = useState<ProductTypeFilter[]>([]);
  const [inStockOnly, setInStockOnly] = useState(false);
  const [selectedBrand, setSelectedBrand] = useState("");
  const [selectedMainCategory, setSelectedMainCategory] = useState("");
  const [selectedSubCategory, setSelectedSubCategory] = useState("");
  const [discount, setDiscount] = useState<number>(0);
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
  const [sortBy, setSortBy] = useState<SortOption>("stock-desc");

  const [products, setProducts] = useState<Product[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [availableBrands, setAvailableBrands] = useState<string[]>([]);
  const [availableMainCategories, setAvailableMainCategories] = useState<string[]>([]);
  const [availableSubCategories, setAvailableSubCategories] = useState<string[]>([]);
  const [subCategoriesByMainCategory, setSubCategoriesByMainCategory] = useState<Record<string, string[]>>({});
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [statusMessage, setStatusMessage] = useState<Message | null>(null);
  const [lastUpdated, setLastUpdated] = useState<string>("");
  const [executionTimeMs, setExecutionTimeMs] = useState<number | null>(null);
  const [isCached, setIsCached] = useState(false);
  const [isFeatured, setIsFeatured] = useState(false);

  // In-Memory Client Cache (0ms Instant Response)
  const searchCache = useRef<Map<string, SearchResult>>(new Map());
  const isInitialMount = useRef(true);
  const abortControllerRef = useRef<AbortController | null>(null);
  const searchRequestIdRef = useRef(0);
  const skipNextDebouncedSearchRef = useRef(false);
  // One random featured set per visit, so clearing the search shows the same picks.
  const featuredCacheRef = useRef<SearchResult | null>(null);

  // Client-side Sort
  const sortedProducts = useMemo(() => {
    let list = [...products];

    // Filter by selectedBrand if specified
    if (selectedBrand) {
      list = list.filter(
        (p) => (p.brand || "").trim().toUpperCase() === selectedBrand.toUpperCase()
      );
    }

    // Featured picks keep their random order unless the user picks another sort.
    if (sortBy === "stock-desc" && !isFeatured) {
      list.sort((a, b) => {
        const totalA = (Number(a.totalStock) || 0) + (Number(a.incoming) || 0);
        const totalB = (Number(b.totalStock) || 0) + (Number(b.incoming) || 0);
        return totalB - totalA;
      });
    } else if (sortBy === "price-asc") {
      list.sort((a, b) => (Number(a.price) || 0) - (Number(b.price) || 0));
    } else if (sortBy === "price-desc") {
      list.sort((a, b) => (Number(b.price) || 0) - (Number(a.price) || 0));
    } else if (sortBy === "sku-asc") {
      list.sort((a, b) =>
        (a.goodCode || "").localeCompare(b.goodCode || "", undefined, {
          numeric: true,
          sensitivity: "base",
        })
      );
    }
    return list;
  }, [products, sortBy, selectedBrand, isFeatured]);

  const getCacheKey = (
    p: string,
    s: string,
    t: ProductTypeFilter[],
    inStock: boolean,
    brand?: string,
    sort: SortOption = "stock-desc",
    mainCategory = "",
    subCategory = ""
  ) => {
    return `${p.toLowerCase().trim()}|${s.toLowerCase().trim()}|${[...t].sort().join(",")}|${inStock}|${(brand || "").toLowerCase().trim()}|${mainCategory}|${subCategory}|${sort}`;
  };

  const updateUrl = (
    p: string,
    s: string,
    t: ProductTypeFilter[],
    inStock: boolean,
    brand?: string,
    disc?: number,
    sort: SortOption = "stock-desc",
    mainCategory = "",
    subCategory = ""
  ) => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams();
    if (p.trim()) params.set("q", p.trim());
    if (s.trim()) params.set("spec", s.trim());
    if (t.length > 0) params.set("types", t.join(","));
    if (inStock) params.set("instock", "true");
    if (brand) params.set("brand", brand);
    if (mainCategory) params.set("mainCategory", mainCategory);
    if (subCategory) params.set("subCategory", subCategory);
    if (disc && disc > 0) params.set("disc", String(disc));
    if (sort !== "stock-desc") params.set("sort", sort);
    const qs = params.toString();
    const newPath = window.location.pathname + (qs ? `?${qs}` : "");
    window.history.replaceState(null, "", newPath);
  };

  const handleSearch = useCallback(
    async (
      overrideProd?: string,
      overrideSpec?: string,
      overrideTypes?: ProductTypeFilter[],
      overrideInStock?: boolean,
      overrideBrand?: string,
      overrideDisc?: number,
      overrideSort?: SortOption,
      overrideMainCategory?: string,
      overrideSubCategory?: string
    ) => {
      const p = overrideProd !== undefined ? overrideProd : productQuery;
      const s = overrideSpec !== undefined ? overrideSpec : specQuery;
      const t = overrideTypes !== undefined ? overrideTypes : productTypes;
      const inStock = overrideInStock !== undefined ? overrideInStock : inStockOnly;
      const brand = overrideBrand !== undefined ? overrideBrand : selectedBrand;
      const disc = overrideDisc !== undefined ? overrideDisc : discount;
      const sort = overrideSort !== undefined ? overrideSort : sortBy;
      const mainCategory = overrideMainCategory !== undefined ? overrideMainCategory : selectedMainCategory;
      const subCategory = overrideSubCategory !== undefined ? overrideSubCategory : selectedSubCategory;
      const requestId = ++searchRequestIdRef.current;

      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      setIsLoadingMore(false);

      if (!p.trim()) {
        updateUrl("", "", t, inStock, "", disc, sort, "", "");
        const showFeatured = (data: SearchResult, fromCache: boolean) => {
          setIsFeatured(true);
          setProducts(data.products || []);
          setTotalCount(data.totalCount ?? data.count);
          setCurrentPage(1);
          setAvailableBrands([]);
          setAvailableMainCategories([]);
          setAvailableSubCategories([]);
          setSubCategoriesByMainCategory({});
          setIsCached(fromCache);
          setExecutionTimeMs(fromCache ? 0 : data.executionTimeMs ?? null);
          setStatusMessage(msg("home.featured", { count: data.products?.length ?? 0 }));
          const latestItem = data.products?.find((prod) => prod.now);
          if (latestItem?.now) setLastUpdated(latestItem.now);
        };
        if (featuredCacheRef.current) {
          setIsLoading(false);
          showFeatured(featuredCacheRef.current, true);
          return;
        }

        const controller = new AbortController();
        abortControllerRef.current = controller;
        setIsLoading(true);
        setStatusMessage(null);
        try {
          const res = await fetchWithAuthRetry("/api/featured", { signal: controller.signal, cache: "no-store" });
          if (!res.ok) throw new Error(`Featured products failed with status ${res.status}`);
          const data: SearchResult = await res.json();
          if (requestId !== searchRequestIdRef.current) return;
          featuredCacheRef.current = data;
          showFeatured(data, false);
        } catch (err: unknown) {
          if (requestId !== searchRequestIdRef.current) return;
          if (err instanceof Error && err.name === "AbortError") return;
          console.error("Featured products error:", err);
          setIsFeatured(false);
          setProducts([]);
          setTotalCount(0);
          setStatusMessage(msg("home.featuredFailed"));
        } finally {
          if (requestId === searchRequestIdRef.current) {
            abortControllerRef.current = null;
            setIsLoading(false);
          }
        }
        return;
      }

      // Sync URL
      updateUrl(p, s, t, inStock, brand, disc, sort, mainCategory, subCategory);

      // Check In-Memory Cache (0ms)
      const cacheKey = getCacheKey(p, s, t, inStock, brand, sort, mainCategory, subCategory);
      const cached = searchCache.current.get(cacheKey);

      if (cached) {
        setIsLoading(false);
        setProducts(cached.products || []);
        setTotalCount(cached.totalCount ?? cached.count);
        setCurrentPage(1);
        setAvailableBrands(cached.availableBrands || []);
        setAvailableMainCategories(cached.availableMainCategories || []);
        setAvailableSubCategories(cached.availableSubCategories || []);
        setSubCategoriesByMainCategory(cached.subCategoriesByMainCategory || {});
        setIsFeatured(false);
        setIsCached(true);
        setExecutionTimeMs(0);

        if (cached.products && cached.products.length > 0) {
          setStatusMessage(msg("home.found", { count: cached.totalCount ?? cached.count }));
          const latestItem = cached.products.find((prod) => prod.now);
          if (latestItem?.now) setLastUpdated(latestItem.now);
        } else {
          setStatusMessage(msg("home.noMatch"));
        }
        return;
      }

      const controller = new AbortController();
      abortControllerRef.current = controller;

      setIsLoading(true);
      setStatusMessage(null);
      setIsCached(false);
      const requestStart = performance.now();

      try {
        const params = new URLSearchParams({
          productQuery: p.trim(),
          specQuery: s.trim(),
          productTypes: t.join(","),
          sortBy: sort,
        });
        if (inStock) {
          params.set("inStockOnly", "true");
        }
        if (brand) {
          params.set("brand", brand);
        }
        if (mainCategory) params.set("mainCategory", mainCategory);
        if (subCategory) params.set("subCategory", subCategory);
        params.set("offset", "0");

        const res = await fetchWithAuthRetry(`/api/search?${params.toString()}`, {
          signal: controller.signal,
          cache: "no-store",
        });

        if (!res.ok) {
          throw new Error(`Search failed with status ${res.status}`);
        }

        const data: SearchResult = await res.json();
        if (requestId !== searchRequestIdRef.current) return;
        const duration = Math.round(performance.now() - requestStart);
        setExecutionTimeMs(data.executionTimeMs || duration);

        // Store in LRU Cache (limit to 50 entries)
        if (searchCache.current.size >= 50) {
          const firstKey = searchCache.current.keys().next().value;
          if (firstKey) searchCache.current.delete(firstKey);
        }
        searchCache.current.set(cacheKey, data);

        setIsFeatured(false);
        setProducts(data.products || []);
        setTotalCount(data.totalCount ?? data.count);
        setCurrentPage(1);
        setAvailableBrands(data.availableBrands || []);
        setAvailableMainCategories(data.availableMainCategories || []);
        setAvailableSubCategories(data.availableSubCategories || []);
        setSubCategoriesByMainCategory(data.subCategoriesByMainCategory || {});

        if (data.products && data.products.length > 0) {
          setStatusMessage(msg("home.found", { count: data.totalCount ?? data.count }));
          const latestItem = data.products.find((prod) => prod.now);
          if (latestItem?.now) {
            setLastUpdated(latestItem.now);
          }
        } else {
          setStatusMessage(msg("home.noMatch"));
        }
      } catch (err: unknown) {
        if (requestId !== searchRequestIdRef.current) return;
        if (err instanceof Error && err.name === "AbortError") {
          return;
        }
        console.error("Search error:", err);
        setStatusMessage(err instanceof Error ? { text: err.message } : msg("home.searchError"));
        setProducts([]);
        setTotalCount(0);
        setCurrentPage(1);
        setAvailableBrands([]);
        setAvailableMainCategories([]);
        setAvailableSubCategories([]);
        setSubCategoriesByMainCategory({});
        setExecutionTimeMs(null);
      } finally {
        if (requestId === searchRequestIdRef.current) {
          abortControllerRef.current = null;
          setIsLoading(false);
        }
      }
    },
    [productQuery, specQuery, productTypes, inStockOnly, selectedBrand, selectedMainCategory, selectedSubCategory, discount, sortBy]
  );
  const handleSearchRef = useRef(handleSearch);
  useEffect(() => {
    handleSearchRef.current = handleSearch;
  }, [handleSearch]);

  const handleGoToPage = async (page: number) => {
    if (page < 1 || page === currentPage) return;
    const requestId = searchRequestIdRef.current;
    const controller = new AbortController();
    abortControllerRef.current?.abort();
    abortControllerRef.current = controller;
    setIsLoadingMore(true);

    try {
      const params = new URLSearchParams({
        productQuery: productQuery.trim(),
        specQuery: specQuery.trim(),
        productTypes: productTypes.join(","),
        offset: String((page - 1) * PAGE_SIZE),
        sortBy,
      });
      if (inStockOnly) params.set("inStockOnly", "true");
      if (selectedBrand) params.set("brand", selectedBrand);
      if (selectedMainCategory) params.set("mainCategory", selectedMainCategory);
      if (selectedSubCategory) params.set("subCategory", selectedSubCategory);

      const response = await fetchWithAuthRetry(`/api/search?${params.toString()}`, {
        signal: controller.signal,
        cache: "no-store",
      });
      if (!response.ok) throw new Error(`Search failed with status ${response.status}`);

      const data: SearchResult = await response.json();
      if (requestId !== searchRequestIdRef.current) return;
      setProducts(data.products || []);
      setTotalCount(data.totalCount ?? totalCount);
      setAvailableBrands(data.availableBrands || []);
      setAvailableMainCategories(data.availableMainCategories || []);
      setAvailableSubCategories(data.availableSubCategories || []);
      setSubCategoriesByMainCategory(data.subCategoriesByMainCategory || {});
      setCurrentPage(page);
      if (typeof window !== "undefined") {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name !== "AbortError") {
        setStatusMessage(msg("home.pageLoadFailed"));
      }
    } finally {
      if (requestId === searchRequestIdRef.current) {
        abortControllerRef.current = null;
        setIsLoadingMore(false);
      }
    }
  };

  const handleResetFilters = () => {
    setProductQuery("");
    setSpecQuery("");
    setProductTypes([]);
    setInStockOnly(false);
    setSelectedBrand("");
    setSelectedMainCategory("");
    setSelectedSubCategory("");
    setDiscount(0);
    setSortBy("stock-desc");
    handleSearch("", "", [], false, "", 0, "stock-desc", "", "");
  };

  const handleCloseProductModal = useCallback(() => {
    setSelectedProduct(null);
  }, []);

  // Initialize from URL query parameters on mount
  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const q = params.get("q") ?? "";
      const spec = params.get("spec") ?? "";
      const typesStr = params.get("types");
      const instock = params.get("instock") === "true";
      const brand = params.get("brand") ?? "";
      const mainCategory = params.get("mainCategory") ?? "";
      const subCategory = params.get("subCategory") ?? "";
      const disc = Number(params.get("disc") || 0);
      const requestedSort = params.get("sort");
      const validSorts: SortOption[] = ["stock-desc", "price-asc", "price-desc", "sku-asc"];
      const parsedSort = validSorts.includes(requestedSort as SortOption)
        ? (requestedSort as SortOption)
        : "stock-desc";

      const validTypes: ProductTypeFilter[] = ["equipment", "other", "spare"];
      const parsedTypes: ProductTypeFilter[] = typesStr
        ? typesStr
            .split(",")
            .map((t) => t.trim())
            .filter((t): t is ProductTypeFilter =>
              validTypes.includes(t as ProductTypeFilter)
            )
        : [];

      // No type ticked means every type.
      const finalTypes: ProductTypeFilter[] = parsedTypes;

      const hasUrlFilters =
        q !== "" ||
        spec !== "" ||
        finalTypes.length > 0 ||
        instock ||
        brand !== "" ||
        mainCategory !== "" ||
        subCategory !== "" ||
        disc !== 0 ||
        parsedSort !== "stock-desc";
      skipNextDebouncedSearchRef.current = hasUrlFilters;

      startTransition(() => {
        setProductQuery(q);
        setSpecQuery(spec);
        setProductTypes(finalTypes);
        setInStockOnly(instock);
        setSelectedBrand(brand);
        setSelectedMainCategory(mainCategory);
        setSelectedSubCategory(subCategory);
        setDiscount(disc);
        setSortBy(parsedSort);
      });

      const initialSearchTimer = window.setTimeout(() => {
        void getCurrentUser().then((user) => {
          if (user) {
            handleSearchRef.current(q, spec, finalTypes, instock, brand, disc, parsedSort, mainCategory, subCategory);
          }
        });
      }, 0);
      return () => window.clearTimeout(initialSearchTimer);
    }
  }, []);

  useEffect(() => {
    return () => {
      searchRequestIdRef.current += 1;
      abortControllerRef.current?.abort();
    };
  }, []);

  // Debounced Search-as-you-type (300ms Debounce)
  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }

    const timer = setTimeout(() => {
      if (skipNextDebouncedSearchRef.current) {
        skipNextDebouncedSearchRef.current = false;
        return;
      }
      handleSearchRef.current(
        productQuery,
        specQuery,
        productTypes,
        inStockOnly,
        selectedBrand,
        discount,
        sortBy,
        selectedMainCategory,
        selectedSubCategory
      );
    }, 300);

    return () => clearTimeout(timer);
  }, [productQuery, specQuery, productTypes, inStockOnly, selectedBrand, selectedMainCategory, selectedSubCategory, discount, sortBy]);

  return (
    <div className="min-h-screen bg-canvas flex flex-col font-sans">
      <Header />

      <main className="flex-1 max-w-[1550px] w-full mx-auto px-4 sm:px-6 py-6">
        <SearchPanel
          productQuery={productQuery}
          setProductQuery={setProductQuery}
          specQuery={specQuery}
          setSpecQuery={setSpecQuery}
          productTypes={productTypes}
          setProductTypes={setProductTypes}
          inStockOnly={inStockOnly}
          setInStockOnly={setInStockOnly}
          selectedBrand={selectedBrand}
          setSelectedBrand={setSelectedBrand}
          availableBrands={availableBrands}
          selectedMainCategory={selectedMainCategory}
          setSelectedMainCategory={setSelectedMainCategory}
          selectedSubCategory={selectedSubCategory}
          setSelectedSubCategory={setSelectedSubCategory}
          availableMainCategories={availableMainCategories}
          availableSubCategories={availableSubCategories}
          subCategoriesByMainCategory={subCategoriesByMainCategory}
          discount={discount}
          setDiscount={setDiscount}
          viewMode={viewMode}
          setViewMode={setViewMode}
          sortBy={sortBy}
          setSortBy={setSortBy}
          onSearch={handleSearch}
          onResetFilters={handleResetFilters}
          isLoading={isLoading}
          lastUpdated={lastUpdated}
          executionTimeMs={executionTimeMs}
          isCached={isCached}
        />

        {/* Results Status & Sorting Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between min-h-[32px] mb-4 px-1 gap-2 text-sm text-muted font-medium">
          <div className="flex items-center gap-2">
            {isLoading ? (
              <span className="text-brand font-bold animate-pulse flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#0c7255] animate-ping" />
                {t("home.searching")}
              </span>
            ) : statusMessage ? (
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-bold text-ink">{render(statusMessage)}</span>
                {isCached && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-success-soft text-success border border-success/20">
                    <Zap className="w-3 h-3 fill-current" />
                    {t("home.cached")}
                  </span>
                )}
                {discount > 0 && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-extrabold bg-danger-soft text-danger border border-danger/20">
                    {t("home.discountBadge", { discount })}
                  </span>
                )}
                {selectedBrand && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-bold bg-warning-soft text-warning border border-accent/40">
                    {t("home.brandBadge", { brand: selectedBrand })}
                  </span>
                )}
                {selectedMainCategory && <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-bold bg-warning-soft text-warning border border-accent/40">{t("home.mainCategoryBadge", { category: selectedMainCategory })}</span>}
                {selectedSubCategory && <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-bold bg-warning-soft text-warning border border-accent/40">{t("home.subCategoryBadge", { category: selectedSubCategory })}</span>}
              </div>
            ) : null}
          </div>

          {sortedProducts.length > 0 && (
            <div className="flex items-center gap-3 text-xs text-muted">
              {inStockOnly && (
                <span className="text-success font-bold bg-success-soft px-2.5 py-0.5 rounded-full border border-success/30">
                  {t("home.inStockOnly")}
                </span>
              )}
              <span>
                {t("home.showing", {
                  from: (sortedProducts.length > 0 ? (currentPage - 1) * PAGE_SIZE + 1 : 0).toLocaleString(numberLocale),
                  to: ((currentPage - 1) * PAGE_SIZE + sortedProducts.length).toLocaleString(numberLocale),
                  total: totalCount.toLocaleString(numberLocale),
                  view: viewMode === "grid" ? t("home.gridView") : t("home.tableView"),
                })}
              </span>
            </div>
          )}
        </div>

        {/* Product Display: Grid View vs Table View */}
        {sortedProducts.length > 0 ? (
          viewMode === "grid" ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-5">
              {sortedProducts.map((product) => (
                <ProductCard
                  key={product.goodId}
                  product={product}
                  discount={discount}
                  onOpenModal={(p) => setSelectedProduct(p)}
                />
              ))}
            </div>
          ) : (
            <ProductTable
              products={sortedProducts}
              discount={discount}
              onOpenModal={(p) => setSelectedProduct(p)}
            />
          )
        ) : (
          !isLoading && (
            <div
              style={{
                boxShadow: "var(--shadow)",
                borderRadius: "var(--radius-xl)",
              }}
              className="bg-surface border border-line p-12 text-center my-8 max-w-lg mx-auto"
            >
              <div className="empty-visual">
                <PackageSearch className="w-9 h-9" />
              </div>
              <h3 className="text-lg font-bold text-ink">{t("home.emptyTitle")}</h3>
              <p className="text-xs text-muted mt-2 leading-relaxed max-w-sm mx-auto">
                {t("home.emptyHint")}
              </p>
              <button
                type="button"
                onClick={handleResetFilters}
                className="mt-4 px-4 py-2 rounded-[12px] bg-surface-soft hover:bg-brand-soft text-ink hover:text-brand border border-line font-bold text-xs transition-colors cursor-pointer"
              >
                {t("home.clearAll")}
              </button>
            </div>
          )
        )}

        {(() => {
          const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
          if (totalPages <= 1) return null;
          return (
            <div className="flex items-center justify-center gap-1.5 py-8 flex-wrap">
              <button
                type="button"
                onClick={() => handleGoToPage(currentPage - 1)}
                disabled={currentPage <= 1 || isLoadingMore || isLoading}
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-line bg-surface text-brand hover:bg-brand-soft disabled:cursor-not-allowed disabled:opacity-40 transition-colors"
                aria-label={t("home.previous")}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              {getPageNumbers(currentPage, totalPages).map((p, idx) =>
                p === "..." ? (
                  <span key={`ellipsis-${idx}`} className="px-1.5 text-xs text-muted">
                    …
                  </span>
                ) : (
                  <button
                    key={p}
                    type="button"
                    onClick={() => handleGoToPage(p)}
                    disabled={isLoadingMore || isLoading}
                    className={`min-w-9 h-9 px-2 rounded-lg text-sm font-bold transition-colors disabled:cursor-not-allowed ${
                      p === currentPage
                        ? "bg-[#0c7255] text-white"
                        : "bg-surface border border-line text-ink hover:bg-brand-soft"
                    }`}
                  >
                    {p}
                  </button>
                )
              )}
              <button
                type="button"
                onClick={() => handleGoToPage(currentPage + 1)}
                disabled={currentPage >= totalPages || isLoadingMore || isLoading}
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-line bg-surface text-brand hover:bg-brand-soft disabled:cursor-not-allowed disabled:opacity-40 transition-colors"
                aria-label={t("home.next")}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          );
        })()}
      </main>

      {/* Product Detail Modal */}
      <ProductModal
        key={`${selectedProduct?.goodId ?? "closed"}-${discount}`}
        product={selectedProduct}
        initialDiscount={discount}
        onClose={handleCloseProductModal}
      />
    </div>
  );
}
