"use client";

import React, { useState } from "react";
import {
  Search,
  Loader2,
  Sparkles,
  Filter,
  X,
  Zap,
  Share2,
  Check,
  LayoutGrid,
  TableProperties,
  ArrowUpDown,
  RotateCcw,
  Percent,
} from "lucide-react";
import { ProductTypeFilter } from "@/lib/types";
import { useI18n } from "@/lib/i18n";

export type ViewMode = "grid" | "table";
export type SortOption = "stock-desc" | "price-asc" | "price-desc" | "sku-asc";

interface SearchPanelProps {
  productQuery: string;
  setProductQuery: (v: string) => void;
  specQuery: string;
  setSpecQuery: (v: string) => void;
  productTypes: ProductTypeFilter[];
  setProductTypes: (v: ProductTypeFilter[]) => void;
  inStockOnly: boolean;
  setInStockOnly: (v: boolean) => void;
  selectedBrand: string;
  setSelectedBrand: (v: string) => void;
  availableBrands: string[];
  selectedMainCategory: string;
  setSelectedMainCategory: (v: string) => void;
  selectedSubCategory: string;
  setSelectedSubCategory: (v: string) => void;
  availableMainCategories: string[];
  availableSubCategories: string[];
  subCategoriesByMainCategory: Record<string, string[]>;
  discount: number;
  setDiscount: (d: number) => void;
  viewMode: ViewMode;
  setViewMode: (v: ViewMode) => void;
  sortBy: SortOption;
  setSortBy: (v: SortOption) => void;
  onSearch: (
    p?: string,
    s?: string,
    t?: ProductTypeFilter[],
    inStock?: boolean,
    brand?: string,
    discount?: number,
    sort?: SortOption,
    mainCategory?: string,
    subCategory?: string
  ) => void;
  onResetFilters: () => void;
  isLoading: boolean;
  lastUpdated?: string;
  executionTimeMs?: number | null;
  isCached?: boolean;
}

export function SearchPanel({
  productQuery,
  setProductQuery,
  specQuery,
  setSpecQuery,
  productTypes,
  setProductTypes,
  inStockOnly,
  setInStockOnly,
  selectedBrand,
  setSelectedBrand,
  availableBrands,
  selectedMainCategory,
  setSelectedMainCategory,
  selectedSubCategory,
  setSelectedSubCategory,
  availableMainCategories,
  availableSubCategories,
  subCategoriesByMainCategory,
  discount,
  setDiscount,
  viewMode,
  setViewMode,
  sortBy,
  setSortBy,
  onSearch,
  onResetFilters,
  isLoading,
  lastUpdated,
  executionTimeMs,
  isCached,
}: SearchPanelProps) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);

  const toggleType = (type: ProductTypeFilter) => {
    let nextTypes: ProductTypeFilter[];
    if (productTypes.includes(type)) {
      nextTypes = productTypes.filter((t) => t !== type);
    } else {
      nextTypes = [...productTypes, type];
    }
    setProductTypes(nextTypes);
    onSearch(productQuery, specQuery, nextTypes, inStockOnly, selectedBrand);
  };

  const handleToggleInStock = (checked: boolean) => {
    setInStockOnly(checked);
    onSearch(productQuery, specQuery, productTypes, checked, selectedBrand);
  };

  const handleBrandChange = (brand: string) => {
    setSelectedBrand(brand);
    onSearch(productQuery, specQuery, productTypes, inStockOnly, brand);
  };

  const handleMainCategoryChange = (mainCategory: string) => {
    setSelectedMainCategory(mainCategory);
    setSelectedSubCategory("");
    onSearch(productQuery, specQuery, productTypes, inStockOnly, selectedBrand, discount, sortBy, mainCategory, "");
  };

  const handleSubCategoryChange = (subCategory: string) => {
    setSelectedSubCategory(subCategory);
    onSearch(productQuery, specQuery, productTypes, inStockOnly, selectedBrand, discount, sortBy, selectedMainCategory, subCategory);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      onSearch(productQuery, specQuery, productTypes, inStockOnly, selectedBrand);
    }
  };

  const quickSearch = (prod: string, spec: string, types: ProductTypeFilter[]) => {
    setProductQuery(prod);
    setSpecQuery(spec);
    setProductTypes(types);
    setSelectedBrand("");
    setSelectedMainCategory("");
    setSelectedSubCategory("");
    onSearch(prod, spec, types, inStockOnly, "", discount, sortBy, "", "");
  };

  const handleShare = async () => {
    if (typeof window === "undefined") return;
    try {
      const params = new URLSearchParams();
      if (productQuery.trim()) params.set("q", productQuery.trim());
      if (specQuery.trim()) params.set("spec", specQuery.trim());
      if (productTypes.length) params.set("types", productTypes.join(","));
      if (inStockOnly) params.set("instock", "true");
      if (selectedBrand) params.set("brand", selectedBrand);
      if (selectedMainCategory) params.set("mainCategory", selectedMainCategory);
      if (selectedSubCategory) params.set("subCategory", selectedSubCategory);
      if (discount > 0) params.set("disc", String(discount));
      if (sortBy !== "stock-desc") params.set("sort", sortBy);
      const query = params.toString();
      const relativeUrl = `${window.location.pathname}${query ? `?${query}` : ""}`;
      const shareUrl = `${window.location.origin}${relativeUrl}`;
      window.history.replaceState(null, "", relativeUrl);
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // fallback
    }
  };

  const visibleSubCategories = selectedMainCategory
    ? subCategoriesByMainCategory[selectedMainCategory] || []
    : availableSubCategories;
  const hasActiveFilters =
    productQuery !== "" ||
    specQuery !== "" ||
    inStockOnly ||
    selectedBrand !== "" ||
    selectedMainCategory !== "" ||
    selectedSubCategory !== "" ||
    discount !== 0 ||
    productTypes.length > 0;

  return (
    <div
      style={{
        boxShadow: "var(--shadow)",
        borderRadius: "var(--radius-xl)",
      }}
      className="bg-surface p-5 sm:p-6 border border-line mb-6 transition-all"
    >
      {/* Design System Eyebrow */}
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="eyebrow">{t("search.eyebrow")}</div>
        <span className="text-[11px] font-bold text-muted hidden md:inline-flex items-center gap-1">
          <span className="w-1.5 h-1.5 rounded-full bg-[#087443]" />
          {t("search.system")}
        </span>
      </div>

      {/* Search Input Controls - Aligned Horizontal Rows */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.3fr_1fr_auto] gap-4 items-start">
        {/* Product Name Input */}
        <div>
          <div className="flex items-center justify-between h-5 mb-1.5">
            <label id="product-query-label" htmlFor="product-query" className="block text-xs font-bold text-brand uppercase tracking-wide">
              {t("search.productLabel")}
            </label>
          </div>
          <div className="relative">
            <input
              id="product-query"
              type="text"
              value={productQuery}
              onChange={(e) => setProductQuery(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={t("search.productPlaceholder")}
              className="w-full h-11 px-3.5 pr-8 rounded-[14px] bg-surface-soft border border-line text-sm text-ink focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/10 focus:bg-surface transition-all placeholder:text-muted/70 font-medium"
            />
            {productQuery && (
              <button
                type="button"
                onClick={() => setProductQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink p-0.5"
                title={t("search.clearInput")}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Specification Input */}
        <div>
          <div className="flex items-center justify-between h-5 mb-1.5">
            <label id="spec-query-label" htmlFor="spec-query" className="block text-xs font-bold text-brand uppercase tracking-wide">
              {t("search.specLabel")}
            </label>
          </div>
          <div className="relative">
            <input
              id="spec-query"
              type="text"
              value={specQuery}
              onChange={(e) => setSpecQuery(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={t("search.specPlaceholder")}
              className="w-full h-11 px-3.5 pr-8 rounded-[14px] bg-surface-soft border border-line text-sm text-ink focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/10 focus:bg-surface transition-all placeholder:text-muted/70 font-medium"
            />
            {specQuery && (
              <button
                type="button"
                onClick={() => setSpecQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink p-0.5"
                title={t("search.clearSpec")}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Search Action, Speed Badge & Share */}
        <div>
          <div className="flex items-center justify-between h-5 mb-1.5 px-0.5 text-[11px] text-muted whitespace-nowrap gap-2">
            {lastUpdated && <span>{t("search.updated", { date: lastUpdated })}</span>}
            {executionTimeMs !== undefined && executionTimeMs !== null && (
              <span
                className={`inline-flex items-center gap-1 font-bold ${
                  isCached ? "text-purple-700" : "text-success"
                }`}
              >
                <Zap className="w-3 h-3 fill-current" />
                {isCached ? t("search.cachedSpeed") : `${executionTimeMs}ms`}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() =>
                onSearch(productQuery, specQuery, productTypes, inStockOnly, selectedBrand)
              }
              disabled={isLoading || !productQuery.trim()}
              className="h-11 px-7 rounded-[14px] bg-[#0c7255] hover:bg-[#095a43] text-white font-bold text-sm flex items-center justify-center gap-2 transition-all shadow-xs disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer flex-1"
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{t("search.searching")}</span>
                </>
              ) : (
                <>
                  <Search className="w-4 h-4" />
                  <span>{t("search.submit")}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleShare}
              title={t("search.share")}
              className="h-11 w-11 rounded-[14px] border border-line hover:border-brand hover:text-brand text-muted bg-surface flex items-center justify-center transition-all cursor-pointer shadow-2xs"
            >
              {copied ? (
                <Check className="w-4 h-4 text-success" />
              ) : (
                <Share2 className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Middle Filter Bar: Product Types, In-Stock, Brand Selector */}
      <div className="mt-4 pt-4 border-t border-line/70 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 text-xs font-bold text-brand mr-1">
            <Filter className="w-3.5 h-3.5" />
            <span>{t("search.typeLabel")}</span>
          </div>

          <label className="inline-flex items-center gap-1.5 bg-surface-soft hover:bg-brand-soft border border-line rounded-[10px] px-3 py-1.5 cursor-pointer text-xs font-semibold text-ink transition-colors select-none">
            <input
              type="checkbox"
              checked={productTypes.includes("equipment")}
              onChange={() => toggleType("equipment")}
              className="w-3.5 h-3.5 rounded text-brand accent-brand cursor-pointer"
            />
            <span>{t("search.typeEquipment")}</span>
          </label>

          <label className="inline-flex items-center gap-1.5 bg-surface-soft hover:bg-brand-soft border border-line rounded-[10px] px-3 py-1.5 cursor-pointer text-xs font-semibold text-ink transition-colors select-none">
            <input
              type="checkbox"
              checked={productTypes.includes("other")}
              onChange={() => toggleType("other")}
              className="w-3.5 h-3.5 rounded text-brand accent-brand cursor-pointer"
            />
            <span>{t("search.typeOther")}</span>
          </label>

          <label className="inline-flex items-center gap-1.5 bg-surface-soft hover:bg-brand-soft border border-line rounded-[10px] px-3 py-1.5 cursor-pointer text-xs font-semibold text-ink transition-colors select-none">
            <input
              type="checkbox"
              checked={productTypes.includes("spare")}
              onChange={() => toggleType("spare")}
              className="w-3.5 h-3.5 rounded text-brand accent-brand cursor-pointer"
            />
            <span>{t("search.typeSpare")}</span>
          </label>

          {/* In-Stock Only Toggle */}
          <label
            className={`inline-flex items-center gap-2 border rounded-[10px] px-3 py-1.5 cursor-pointer text-xs font-bold transition-all select-none ${
              inStockOnly
                ? "bg-success-soft border-success/40 text-success shadow-2xs"
                : "bg-surface-soft hover:bg-brand-soft border-line text-muted"
            }`}
          >
            <input
              type="checkbox"
              checked={inStockOnly}
              onChange={(e) => handleToggleInStock(e.target.checked)}
              className="w-3.5 h-3.5 rounded text-success accent-success cursor-pointer"
            />
            <span className="flex items-center gap-1.5">
              <span
                className={`w-2 h-2 rounded-full ${
                  inStockOnly ? "bg-[#087443] animate-pulse" : "bg-slate-300"
                }`}
              />
              {t("search.inStockOnly")}
            </span>
          </label>

          {/* Brand Filter Dropdown */}
          {availableBrands.length > 0 && (
            <div className="flex items-center gap-1.5">
              <select
                value={selectedBrand}
                onChange={(e) => handleBrandChange(e.target.value)}
                className="h-8 px-2.5 rounded-[10px] border border-line bg-surface-soft hover:bg-surface text-xs font-semibold text-ink focus:outline-none focus:border-brand cursor-pointer"
              >
                <option value="">{t("search.allBrands")}</option>
                {availableBrands.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>
          )}

          {availableMainCategories.length > 0 && (
            <select value={selectedMainCategory} onChange={(e) => handleMainCategoryChange(e.target.value)} className="h-8 max-w-56 px-2.5 rounded-[10px] border border-line bg-surface-soft hover:bg-surface text-xs font-semibold text-ink focus:outline-none focus:border-brand cursor-pointer">
              <option value="">{t("search.allMainCategories")}</option>
              {availableMainCategories.map((category) => <option key={category} value={category}>{category}</option>)}
            </select>
          )}

          {visibleSubCategories.length > 0 && (
            <select value={selectedSubCategory} onChange={(e) => handleSubCategoryChange(e.target.value)} className="h-8 max-w-56 px-2.5 rounded-[10px] border border-line bg-surface-soft hover:bg-surface text-xs font-semibold text-ink focus:outline-none focus:border-brand cursor-pointer">
              <option value="">{t("search.allSubCategories")}</option>
              {visibleSubCategories.map((category) => <option key={category} value={category}>{category}</option>)}
            </select>
          )}
        </div>

        {/* Quick Search Chips */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold text-muted flex items-center gap-1">
            <Sparkles className="w-3 h-3 text-accent" />
            {t("search.examples")}
          </span>

          <button
            type="button"
            onClick={() => quickSearch("sink", "40x40", ["equipment"])}
            className="text-xs px-2.5 py-1 rounded-full bg-surface-soft hover:bg-brand-soft border border-line text-ink hover:text-brand hover:border-brand transition-all cursor-pointer font-medium"
          >
            Sink + 40x40
          </button>

          <button
            type="button"
            onClick={() => quickSearch("induction", "3500w", ["equipment"])}
            className="text-xs px-2.5 py-1 rounded-full bg-surface-soft hover:bg-brand-soft border border-line text-ink hover:text-brand hover:border-brand transition-all cursor-pointer font-medium"
          >
            Induction + 3500W
          </button>

          <button
            type="button"
            onClick={() => quickSearch("fryer", "8l electric", ["equipment"])}
            className="text-xs px-2.5 py-1 rounded-full bg-surface-soft hover:bg-brand-soft border border-line text-ink hover:text-brand hover:border-brand transition-all cursor-pointer font-medium"
          >
            Fryer + 8L Electric
          </button>

          <button
            type="button"
            onClick={() => quickSearch("gn pan", "1/1", ["other", "equipment"])}
            className="text-xs px-2.5 py-1 rounded-full bg-surface-soft hover:bg-brand-soft border border-line text-ink hover:text-brand hover:border-brand transition-all cursor-pointer font-medium"
          >
            GN Pan + 1/1
          </button>
        </div>
      </div>

      {/* Signature Feature from DESIGN_SYSTEM.md: Quick Discount Buttons */}
      <div className="mt-3.5 pt-3.5 border-t border-line/70 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-bold text-heading flex items-center gap-1">
            <Percent className="w-3.5 h-3.5 text-accent" />
            {t("search.quickDiscount")}
          </span>
          <div className="flex items-center gap-1.5 flex-wrap">
            {[0, 20, 25, 30, 35, 40, 50].map((rate) => (
              <button
                key={rate}
                type="button"
                onClick={() => setDiscount(rate)}
                aria-pressed={discount === rate}
                className={`quick-discount-btn ${discount === rate ? "active" : ""}`}
              >
                {rate === 0 ? t("search.noDiscount") : `${rate}%`}
              </button>
            ))}
            <div className="relative inline-flex items-center w-20">
              <input
                type="number"
                min="0"
                max="100"
                value={discount && ![20, 25, 30, 35, 40, 50].includes(discount) ? discount : ""}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setDiscount(Math.min(100, Math.max(0, isNaN(val) ? 0 : val)));
                }}
                placeholder={t("search.customPercent")}
                className="w-full h-7 px-2 pr-5 rounded-[8px] bg-surface-soft border border-line text-xs font-bold text-ink focus:outline-none focus:border-brand"
              />
              <span className="absolute right-1.5 text-[11px] font-bold text-muted pointer-events-none">
                %
              </span>
            </div>
          </div>
        </div>

        {/* Sorting + View Mode Switcher */}
        <div className="flex w-full min-w-0 flex-wrap items-center gap-3 xl:w-auto">
          <div className="flex min-w-0 max-w-full flex-col items-start gap-1.5 sm:flex-row sm:items-center">
            <span className="text-muted font-medium flex items-center gap-1">
              <ArrowUpDown className="w-3.5 h-3.5 text-muted" />
              {t("search.sortBy")}
            </span>
            <select
              value={sortBy}
              onChange={(e) => {
                const nextSort = e.target.value as SortOption;
                setSortBy(nextSort);
                onSearch(productQuery, specQuery, productTypes, inStockOnly, selectedBrand, discount, nextSort);
              }}
              className="h-8 min-w-0 max-w-full px-2.5 rounded-[10px] border border-line bg-surface font-semibold text-ink text-xs focus:outline-none focus:border-brand cursor-pointer"
            >
              <option value="stock-desc">{t("search.sortStockDesc")}</option>
              <option value="price-asc">{t("search.sortPriceAsc")}</option>
              <option value="price-desc">{t("search.sortPriceDesc")}</option>
              <option value="sku-asc">{t("search.sortSkuAsc")}</option>
            </select>
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={onResetFilters}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-muted hover:text-danger px-2 py-1 rounded-lg hover:bg-danger-soft transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              <span>{t("search.reset")}</span>
            </button>
          )}

          {/* View Mode Toggle */}
          <div className="flex items-center gap-1 bg-surface-soft p-0.5 rounded-[12px] border border-line">
            <button
              type="button"
              onClick={() => setViewMode("grid")}
              aria-pressed={viewMode === "grid"}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[10px] font-bold text-xs transition-all ${
                viewMode === "grid"
                  ? "bg-surface text-brand shadow-2xs"
                  : "text-muted hover:text-ink"
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>{t("search.grid")}</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("table")}
              aria-pressed={viewMode === "table"}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[10px] font-bold text-xs transition-all ${
                viewMode === "table"
                  ? "bg-surface text-brand shadow-2xs"
                  : "text-muted hover:text-ink"
              }`}
            >
              <TableProperties className="w-3.5 h-3.5" />
              <span>{t("search.table")}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
