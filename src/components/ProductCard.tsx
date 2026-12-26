"use client";

import React, { useState } from "react";
import { Product, WarehouseLocation } from "@/lib/types";
import { ExternalLink, Eye, AlertTriangle, Copy, Check, MapPin, Package } from "lucide-react";
import { ShipmentSummary } from "@/components/ShipmentStatus";
import { useI18n } from "@/lib/i18n";
import { CARD_LOCATION_LIMIT, getBranchCode } from "@/lib/warehouse-locations";

interface ProductCardProps {
  product: Product;
  onOpenModal: (product: Product) => void;
  discount?: number;
}

export function ProductCard({ product, onOpenModal, discount = 0 }: ProductCardProps) {
  const { t } = useI18n();
  const [imageError, setImageError] = useState(false);
  const [copiedSku, setCopiedSku] = useState(false);
  const [copiedQuote, setCopiedQuote] = useState(false);

  const formatNumber = (val: number | undefined) => {
    const n = Number(val || 0);
    return n.toLocaleString("en-GB", { maximumFractionDigits: 2 });
  };

  const handleCopySku = (e: React.MouseEvent) => {
    e.stopPropagation();
    const sku = product.goodCode || String(product.goodId);
    if (!sku) return;
    navigator.clipboard.writeText(sku);
    setCopiedSku(true);
    setTimeout(() => setCopiedSku(false), 1800);
  };

  const handleCopyQuote = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const vatPrice = Math.round(discountedPrice * 1.07);
    const quoteText = [
      t("quote.product", { value: product.title || product.goodName }),
      t("quote.sku", { value: sku }),
      hasDiscount
        ? t("quote.priceDiscounted", { discount, price: formatNumber(discountedPrice) })
        : t("quote.priceExVat", { price: formatNumber(discountedPrice) }),
      t("quote.priceVat", { price: formatNumber(vatPrice) }),
      t("quote.stock", { stock: formatNumber(product.totalStock) }) +
        (hasIncoming ? t("quote.incoming", { incoming: formatNumber(product.incoming) }) : ""),
      product.url ? t("quote.details", { url: product.url }) : "",
    ].filter(Boolean).join("\n");

    try {
      await navigator.clipboard.writeText(quoteText);
      setCopiedQuote(true);
      setTimeout(() => setCopiedQuote(false), 1800);
    } catch {
      setCopiedQuote(false);
    }
  };

  const hasImage = Boolean(product.image && !imageError);
  const hasStock = product.totalStock > 0;
  const hasIncoming = product.incoming > 0;
  const sku = product.goodCode || String(product.goodId);
  const locations = product.locations ?? [];
  const hiddenLocationCount = locations.length - CARD_LOCATION_LIMIT;
  const describeLocation = (location: WarehouseLocation) =>
    [
      getBranchCode(location.stockCode),
      location.reserved ? t("product.reserved") : "",
      location.locaCode || location.inveCode,
    ].filter(Boolean).join(" ");

  // Price calculations with discount support
  const originalPrice = product.price || 0;
  const hasDiscount = discount > 0 && originalPrice > 0;
  const discountedPrice = hasDiscount
    ? Math.round(originalPrice * (1 - discount / 100))
    : originalPrice;

  return (
    <article
      onClick={() => onOpenModal(product)}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onOpenModal(product);
        }
      }}
      tabIndex={0}
      aria-keyshortcuts="Enter Space"
      aria-label={t("product.cardAria", { name: product.title || product.goodName })}
      style={{
        boxShadow: "var(--shadow)",
        borderRadius: "var(--radius-xl)",
      }}
      className="bg-surface border border-line p-4.5 transition-all duration-200 flex flex-col justify-between group cursor-pointer hover:border-brand/40 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
    >
      <div>
        {/* Product Image Section */}
        <div className="light-scope w-full h-48 border border-line/60 rounded-[20px] bg-surface flex items-center justify-center overflow-hidden mb-3 group-hover:border-brand/30 transition-all relative">
          {hasImage ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={product.image}
              alt={product.title || product.goodName}
              loading="lazy"
              onError={() => setImageError(true)}
              className="max-w-[88%] max-h-[88%] w-auto h-auto object-contain transition-transform duration-300 group-hover:scale-105"
            />
          ) : (
            <div className="text-muted text-xs flex flex-col items-center gap-1.5">
              <Package className="w-8 h-8 text-line stroke-1" />
              <span className="text-[11px]">{t("product.noImage")}</span>
            </div>
          )}

          {/* Quick view hover button */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenModal(product);
            }}
            className="absolute right-2.5 bottom-2.5 bg-[#0b3b31]/80 hover:bg-[#0b3b31] text-white p-2 rounded-[12px] opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-all duration-200 shadow-sm backdrop-blur-xs flex items-center gap-1 text-[11px] font-medium"
            title={t("product.quickView")}
          >
            <Eye className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t("product.view")}</span>
          </button>
        </div>

        {/* Brand & Status Warning */}
        <div className="flex items-center justify-between gap-2 min-h-[22px] mb-1">
          <span className="text-[11px] font-extrabold text-warning bg-warning-soft px-2 py-0.5 rounded-md uppercase tracking-wider truncate border border-accent/40">
            {product.brand || "SEVENFIVE"}
          </span>

          {product.status && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-danger-soft border border-danger/20 text-danger text-[10px] font-bold whitespace-nowrap">
              <AlertTriangle className="w-2.5 h-2.5" />
              {product.status}
            </span>
          )}
        </div>

        {/* SKU Row with 1-click Copy button */}
        <div className="flex items-center justify-between gap-2 mt-1.5">
          <span className="text-sm font-extrabold text-brand tracking-tight font-mono break-all group-hover:text-brand-strong transition-colors">
            {sku}
          </span>
          <button
            type="button"
            onClick={handleCopySku}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-[8px] text-[10px] font-bold transition-all ${
              copiedSku
                ? "bg-success-soft text-success border border-success/30"
                : "bg-surface-soft hover:bg-brand-soft text-muted hover:text-brand border border-line"
            }`}
            title={t("product.copySku")}
          >
            {copiedSku ? (
              <>
                <Check className="w-3 h-3 text-success" />
                <span>{t("product.copied")}</span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3" />
                <span>{t("product.copy")}</span>
              </>
            )}
          </button>
        </div>

        {/* Product Title */}
        <h3
          className="text-sm font-semibold text-ink line-clamp-2 mt-1.5 min-h-[40px] leading-snug group-hover:text-brand transition-colors"
          title={product.title || product.goodName}
        >
          {product.title || product.goodName}
        </h3>

        {/* Market name identifies the model sales staff quote */}
        {product.goodMarketName && (
          <div
            className="mt-1 text-[11px] font-semibold text-brand-strong truncate"
            title={`${t("product.marketName")}: ${product.goodMarketName}`}
          >
            {product.goodMarketName}
          </div>
        )}

        {/* Winspeed Name if different */}
        {product.goodName && product.goodName !== product.title && (
          <div className="mt-1.5 min-h-[40px] px-2.5 py-1.5 bg-surface-soft rounded-[10px] text-[11px] text-muted line-clamp-2 leading-tight border border-line/60">
            <span className="font-bold text-muted/80 mr-1">Winspeed:</span>
            {product.goodName}
          </div>
        )}

        {/* Product Type & Power Type */}
        <div className="flex items-center gap-1.5 mt-2 text-[10px] font-medium flex-wrap">
          <span className="bg-surface-soft text-ink px-2 py-0.5 rounded-[8px] border border-line/70 font-semibold">
            {product.productType || "Equipment"}
          </span>
          {product.powerType && (
            <span className="bg-warning-soft text-warning px-2 py-0.5 rounded-[8px] border border-accent/50 font-bold">
              {product.powerType}
            </span>
          )}
          {product.category && (
            <span className="bg-info-soft text-info px-2 py-0.5 rounded-[8px] border border-info-line font-semibold">
              {t("product.category", { value: product.category })}
            </span>
          )}
        </div>

        {/* Stock & Price Highlights (with Quick Discount Support) */}
        <div className="flex items-end justify-between gap-2 mt-3.5 pt-3 border-t border-line/70">
          <div>
            <div className="text-[10px] text-muted font-bold uppercase tracking-wider">
              {t("product.totalStock")}
            </div>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span
                className={`inline-flex items-center text-base font-extrabold font-mono ${
                  hasStock ? "text-success pulse-dot" : "text-muted/70"
                }`}
              >
                {formatNumber(product.totalStock)}
              </span>
              {product.unitName && (
                <span className="text-[10px] font-semibold text-muted">{product.unitName}</span>
              )}
              {hasIncoming && (
                <span
                  className="text-[10px] font-bold text-info bg-info-soft px-1.5 py-0.5 rounded border border-info-line"
                  title={t("product.incomingHint")}
                  aria-label={t("product.incomingAria", { count: formatNumber(product.incoming) })}
                >
                  {t("product.incoming")} <span className="font-mono">{formatNumber(product.incoming)}</span>
                </span>
              )}
            </div>
          </div>

          <div className="text-right">
            <div className="text-[10px] text-muted font-medium flex items-center justify-end gap-1">
              {hasDiscount && (
                <span className="bg-[#b42318] text-white px-1.5 py-0.2 rounded text-[9px] font-extrabold">
                  -{discount}%
                </span>
              )}
              <span>{t("product.exVat")}</span>
            </div>

            {hasDiscount ? (
              <div className="flex flex-col items-end">
                <div className="text-base font-extrabold text-brand font-mono leading-tight">
                  ฿{formatNumber(discountedPrice)}
                </div>
                <div className="text-[11px] text-muted line-through font-mono">
                  ฿{formatNumber(originalPrice)}
                </div>
              </div>
            ) : (
              <div className="text-base font-extrabold text-ink font-mono">
                {originalPrice ? `฿${formatNumber(originalPrice)}` : "-"}
              </div>
            )}
          </div>
        </div>

        {/* 5 Warehouse Stock Chips (NI, SH, PK, SM, 04) */}
        <div className="grid grid-cols-5 gap-1 mt-2.5 pt-2 border-t border-line/60">
          {[
            { label: "NI", val: product.stockNI },
            { label: "SH", val: product.stockSH },
            { label: "PK", val: product.stockPK },
            { label: "SM", val: product.stockSM },
            { label: "04", val: product.stock04 },
          ].map((branch) => {
            const hasBranchStock = Number(branch.val) > 0;
            return (
              <div
                key={branch.label}
                title={branch.label === "04" ? t("product.imperfectStock") : undefined}
                className={`py-1 px-0.5 rounded-[8px] text-center transition-colors border ${
                  hasBranchStock
                    ? "bg-success-soft border-success/30 text-success"
                    : "bg-surface-soft border-line/60 text-muted/50"
                }`}
              >
                <div className="text-[9px] font-bold">{branch.label}</div>
                <div
                  className={`text-[11px] font-mono mt-0.5 ${
                    hasBranchStock ? "font-bold" : "font-normal"
                  }`}
                >
                  {hasBranchStock ? formatNumber(branch.val) : "-"}
                </div>
              </div>
            );
          })}
        </div>

        {/* Storage locations: the fullest bins, with the rest in the modal */}
        {locations.length > 0 && (
          <div
            className="flex items-center gap-1.5 mt-2 min-w-0"
            title={t("product.locationsAria", {
              locations: locations.map(describeLocation).join(", "),
            })}
          >
            <MapPin className="w-3 h-3 text-brand shrink-0" aria-hidden="true" />
            <div className="flex items-center gap-1 min-w-0 flex-1 overflow-hidden">
              {locations.slice(0, CARD_LOCATION_LIMIT).map((location, index) => (
                <span
                  key={`${location.stockCode}-${location.locaCode}-${index}`}
                  className={`min-w-0 truncate rounded-[6px] border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                    location.reserved
                      ? "border-accent/50 bg-warning-soft text-warning"
                      : "border-line/70 bg-surface-soft text-ink"
                  }`}
                >
                  {describeLocation(location)}
                </span>
              ))}
            </div>
            {hiddenLocationCount > 0 && (
              <span className="shrink-0 text-[10px] font-semibold text-muted">
                {t("product.moreLocations", { count: hiddenLocationCount })}
              </span>
            )}
          </div>
        )}

        <ShipmentSummary shipments={product.shipments ?? []} />
      </div>

      {/* Action Footer Buttons */}
      <div className="flex items-center gap-2 mt-3.5 pt-2.5 border-t border-line/70">
        <button
          type="button"
          onClick={handleCopyQuote}
          className={`flex-1 py-2 px-2 rounded-[12px] border font-bold text-xs flex items-center justify-center gap-1.5 transition-colors ${
            copiedQuote
              ? "bg-success-soft border-success/30 text-success"
              : "bg-warning-soft hover:bg-warning-soft-2 border-accent/50 text-warning"
          }`}
          title={t("product.copyQuoteTitle")}
        >
          {copiedQuote ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copiedQuote ? t("product.copied") : t("product.copyQuote")}</span>
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpenModal(product);
          }}
          className="flex-1 py-2 px-2 rounded-[12px] bg-surface-soft hover:bg-brand-soft hover:text-brand border border-line text-ink font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
        >
          <Eye className="w-3.5 h-3.5" />
          <span>{t("product.details")}</span>
        </button>

        {product.url && (
          <a
            href={product.url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="p-2 rounded-[12px] border border-line hover:border-brand hover:text-brand text-muted bg-surface hover:bg-brand-soft transition-colors"
            title={t("product.openWebsite")}
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        )}
      </div>
    </article>
  );
}
