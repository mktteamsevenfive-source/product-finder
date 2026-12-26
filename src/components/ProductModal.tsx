"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { Product } from "@/lib/types";
import {
  X,
  ExternalLink,
  Copy,
  Check,
  AlertTriangle,
  Layers,
  MapPin,
  Percent,
  PackagePlus,
  ShieldCheck,
  Tag,
} from "lucide-react";
import { ShipmentTimeline } from "@/components/ShipmentStatus";
import { useI18n } from "@/lib/i18n";
import { getBranchCode } from "@/lib/warehouse-locations";

interface ProductModalProps {
  product: Product | null;
  onClose: () => void;
  initialDiscount?: number;
}

export function ProductModal({ product, onClose, initialDiscount = 0 }: ProductModalProps) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [modalDiscount, setModalDiscount] = useState<number>(initialDiscount);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (!product) return;

    const previouslyFocused = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key !== "Tab") return;
      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (!focusable?.length) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      if (previouslyFocused?.isConnected) previouslyFocused.focus();
    };
  }, [product, onClose]);

  if (!product) return null;

  const copySku = () => {
    navigator.clipboard.writeText(product.goodCode || String(product.goodId));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const formatNumber = (val: number | undefined) => {
    const n = Number(val || 0);
    return n.toLocaleString("en-GB", { maximumFractionDigits: 2 });
  };

  const hasImage = Boolean(product.image && !imageError);
  const sku = product.goodCode || String(product.goodId);

  // Price calculations
  const originalPriceExcl = product.price || 0;
  const originalPriceIncl = Math.round(originalPriceExcl * 1.07);

  const hasDiscount = modalDiscount > 0 && originalPriceExcl > 0;
  const discountedPriceExcl = hasDiscount
    ? Math.round(originalPriceExcl * (1 - modalDiscount / 100))
    : originalPriceExcl;
  const discountedPriceIncl = Math.round(discountedPriceExcl * 1.07);
  const savedAmountExcl = originalPriceExcl - discountedPriceExcl;
  const quickDiscountOptions = [0, 20, 25, 30, 35, 40, 50];
  const branches = [
    { code: "NI", name: t("modal.branchNI"), val: product.stockNI },
    { code: "SH", name: t("modal.branchSH"), val: product.stockSH },
    { code: "PK", name: t("modal.branchPK"), val: product.stockPK },
    { code: "SM", name: t("modal.branchSM"), val: product.stockSM },
    { code: "04", name: t("modal.branch04"), val: product.stock04 },
  ];
  const locations = product.locations ?? [];

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-[#0b3b31]/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
    >
      <div
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        style={{
          boxShadow: "0 25px 70px rgba(11, 35, 27, 0.25)",
          borderRadius: "var(--radius-xl)",
        }}
        className="bg-surface max-w-3xl w-full border border-line overflow-hidden my-6 animate-in fade-in zoom-in-95 duration-200"
      >
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-line flex items-center justify-between bg-surface-soft">
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-warning bg-warning-soft px-2.5 py-0.5 rounded-[8px] border border-accent/40 uppercase tracking-wider">
              {product.brand || "SEVENFIVE"}
            </span>
            {product.status && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-danger-soft text-danger text-sm font-bold border border-danger/20">
                <AlertTriangle className="w-3 h-3" />
                {product.status}
              </span>
            )}
          </div>
          <button
            ref={closeButtonRef}
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-line/60 hover:bg-line text-ink flex items-center justify-center transition-colors cursor-pointer"
            title={t("modal.closeShort")}
            aria-label={t("modal.closeAria")}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 max-h-[75vh] overflow-y-auto custom-scrollbar">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Image Box */}
            <div className="light-scope border border-line rounded-[20px] bg-surface p-4 flex items-center justify-center min-h-[280px]">
              {hasImage ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={product.image}
                  alt={product.title}
                  onError={() => setImageError(true)}
                  className="max-w-full max-h-[290px] object-contain"
                />
              ) : (
                <div className="text-muted text-sm">{t("product.noImage")}</div>
              )}
            </div>

            {/* Product Meta Info */}
            <div className="flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xl font-extrabold text-brand font-mono tracking-tight">
                    {sku}
                  </span>
                  <button
                    onClick={copySku}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-[8px] text-sm font-bold transition-all ${
                      copied
                        ? "bg-success-soft text-success border border-success/30"
                        : "bg-surface-soft hover:bg-brand-soft text-muted hover:text-brand border border-line"
                    }`}
                    title={t("product.copySku")}
                  >
                    {copied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-success" />
                        <span>{t("product.copied")}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>{t("product.copy")}</span>
                      </>
                    )}
                  </button>
                </div>

                <h2 id={titleId} className="text-lg sm:text-xl font-bold text-ink mt-2 leading-snug">
                  {product.title || product.goodName}
                </h2>

                {product.goodMarketName && (
                  <div className="mt-1 text-sm font-semibold text-brand-strong">
                    <span className="font-medium text-muted">{t("product.marketName")}: </span>
                    {product.goodMarketName}
                  </div>
                )}

                {product.goodName && product.goodName !== product.title && (
                  <div className="mt-2.5 p-2.5 bg-surface-soft rounded-[12px] border border-line/60 text-sm text-muted leading-relaxed">
                    <span className="font-bold text-ink">Winspeed: </span>
                    {product.goodName}
                  </div>
                )}

                <div className="flex flex-wrap gap-1.5 mt-3 text-sm">
                  <span className="px-2.5 py-1 bg-surface-soft rounded-[8px] border border-line/60 text-ink font-medium">
                    {product.productType || "Equipment"}
                  </span>
                  {product.powerType && (
                    <span className="px-2.5 py-1 bg-warning-soft border border-accent/50 text-warning rounded-[8px] font-bold">
                      {product.powerType}
                    </span>
                  )}
                  {product.category1 && (
                    <span className="px-2.5 py-1 bg-info-soft border border-info-line text-info rounded-[8px] font-medium">
                      {product.category1}
                    </span>
                  )}
                  {product.category && (
                    <span className="px-2.5 py-1 bg-info-soft border border-info-line text-info rounded-[8px] font-medium">
                      {t("product.category", { value: product.category })}
                    </span>
                  )}
                </div>
              </div>

              {/* Price Cards Grid (Design System standard: Excl VAT and Incl VAT) */}
              <div className="grid grid-cols-2 gap-2.5 mt-4 pt-3 border-t border-line/70">
                <div className="p-3 bg-surface-soft border border-line rounded-[14px]">
                  <div className="flex items-center gap-1 text-xs font-bold text-muted">
                    <Tag className="w-3 h-3 text-muted" />
                    <span>{t("modal.listPrice")}</span>
                  </div>
                  <div className="text-xl font-extrabold text-ink font-mono mt-1">
                    {originalPriceExcl ? `฿${formatNumber(originalPriceExcl)}` : "-"}
                  </div>
                </div>

                <div className="p-3 bg-linear-to-br from-[#0c7255]/8 to-[#0c7255]/2 border border-brand/20 rounded-[14px]">
                  <div className="flex items-center gap-1 text-xs font-bold text-brand">
                    <ShieldCheck className="w-3 h-3 text-brand" />
                    <span>{t("modal.priceVat")}</span>
                  </div>
                  <div className="text-xl font-extrabold text-brand font-mono mt-1">
                    {originalPriceIncl ? `฿${formatNumber(originalPriceIncl)}` : "-"}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Signature Feature: Full Discount Calculator Box */}
          <div className="discount-calc-box mt-5">
            <div className="flex items-center justify-between gap-2 mb-2.5 flex-wrap">
              <div className="flex items-center gap-1.5 text-sm font-bold text-heading">
                <Percent className="w-3.5 h-3.5 text-accent" />
                <span>{t("modal.discountCalculator")}</span>
              </div>
              <span
                className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                  modalDiscount > 0
                    ? "bg-danger-soft text-danger border border-danger/20"
                    : "bg-brand-soft text-brand"
                }`}
              >
                {modalDiscount > 0 ? t("modal.discountBadge", { discount: modalDiscount }) : t("modal.regularPrice")}
              </span>
            </div>

            <div className="flex items-center gap-2 flex-wrap mb-3">
              <div className="relative flex items-center w-24">
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={modalDiscount || ""}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    setModalDiscount(Math.min(100, Math.max(0, isNaN(val) ? 0 : val)));
                  }}
                  placeholder="0"
                  className="w-full h-9 px-2.5 pr-6 rounded-[8px] bg-surface border border-line text-sm font-bold text-ink focus:outline-none focus:border-brand"
                />
                <span className="absolute right-2 text-sm font-bold text-muted pointer-events-none">
                  %
                </span>
              </div>

              <div className="flex items-center gap-1 flex-wrap">
                {quickDiscountOptions.map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => setModalDiscount(rate)}
                    className={`quick-discount-btn ${modalDiscount === rate ? "active" : ""}`}
                    style={{ padding: "6px 10px", fontSize: "0.8125rem" }}
                  >
                    {rate === 0 ? t("modal.clear") : `${rate}%`}
                  </button>
                ))}
              </div>
            </div>

            {/* Discount Results Breakdown */}
            {hasDiscount && (
              <div className="pt-2.5 border-t border-dashed border-brand/20 flex flex-col gap-1.5 text-sm">
                <div className="flex items-center justify-between text-muted">
                  <span>{t("modal.saved")}</span>
                  <strong className="text-danger font-mono font-bold">
                    -฿{formatNumber(savedAmountExcl)}
                  </strong>
                </div>
                <div className="flex items-center justify-between text-muted">
                  <span>{t("modal.discountedExVat")}</span>
                  <strong className="text-ink font-mono font-bold">
                    ฿{formatNumber(discountedPriceExcl)}
                  </strong>
                </div>
                <div className="mt-1 p-2.5 rounded-[12px] bg-linear-to-r from-[#0c7255]/12 to-[#0c7255]/4 border border-brand/25 flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-1.5 text-sm font-bold text-brand-strong">
                    <ShieldCheck className="w-4 h-4 text-brand" />
                    <span>{t("modal.discountedVat")}</span>
                  </div>
                  <div className="text-xl font-extrabold text-brand font-mono">
                    ฿{formatNumber(discountedPriceIncl)}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 5 Warehouse Branches Breakdown */}
          <div className="mt-6 pt-4 border-t border-line">
            <h4 className="text-sm font-bold text-heading uppercase tracking-wide mb-2.5 flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-brand" />
              <span>{t("modal.branchStock")}</span>
            </h4>
            <div className="mb-3 grid grid-cols-2 gap-2">
              <div className="rounded-[10px] border border-success/30 bg-success-soft px-3 py-2">
                <div className="text-xs font-bold uppercase text-success">{t("product.totalStock")}</div>
                <div className="mt-0.5 flex items-baseline gap-1.5">
                  <span className="font-mono text-xl font-extrabold text-success">
                    {formatNumber(product.totalStock)}
                  </span>
                  {product.unitName && (
                    <span className="text-xs font-semibold text-success">{product.unitName}</span>
                  )}
                </div>
              </div>
              <div className="rounded-[10px] border border-info-line bg-info-soft px-3 py-2">
                <div className="flex items-center gap-1 text-xs font-bold uppercase text-info">
                  <PackagePlus className="h-3 w-3" />
                  {t("product.incoming")}
                </div>
                <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2">
                  <span className="font-mono text-xl font-extrabold text-info">
                    {product.incoming > 0 ? formatNumber(product.incoming) : "-"}
                  </span>
                  <span className="text-xs font-semibold text-info">
                    {t("product.incomingNotIncluded")}
                  </span>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
              {branches.map((branch) => {
                const hasStock = Number(branch.val) > 0;
                return (
                  <div
                    key={branch.code}
                    title={branch.code === "04" ? t("product.imperfectStock") : undefined}
                    className={`p-2.5 rounded-[14px] text-center transition-colors border ${
                      hasStock
                        ? "bg-success-soft border-success/40 text-success font-bold shadow-2xs"
                        : "bg-surface-soft border-line text-muted"
                    }`}
                  >
                    <div className="text-sm font-bold">{branch.code}</div>
                    <div className="text-xs text-muted truncate">{branch.name}</div>
                    <div className="text-lg font-extrabold font-mono mt-1">
                      {hasStock ? formatNumber(branch.val) : "-"}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Storage locations, fullest first */}
            {locations.length > 0 && (
              <div className="mt-3">
                <div className="text-xs font-bold text-heading mb-1.5">
                  {t("modal.locations", { count: locations.length })}
                </div>
                <div className="overflow-x-auto rounded-[12px] border border-line">
                  <table className="w-full text-sm">
                    <thead className="bg-surface-soft text-xs font-bold uppercase text-muted">
                      <tr>
                        <th scope="col" className="px-3 py-1.5 text-left">{t("modal.locationBranch")}</th>
                        <th scope="col" className="px-3 py-1.5 text-left">{t("modal.locationInventory")}</th>
                        <th scope="col" className="px-3 py-1.5 text-left">{t("modal.locationCode")}</th>
                        <th scope="col" className="px-3 py-1.5 text-right">{t("modal.locationQty")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line/60">
                      {locations.map((location, index) => {
                        const branchCode = getBranchCode(location.stockCode);
                        const branchName = branches.find((branch) => branch.code === branchCode)?.name;
                        return (
                          <tr key={`${location.stockCode}-${location.locaCode}-${index}`}>
                            <td className="px-3 py-1.5 whitespace-nowrap font-bold text-ink">
                              {branchCode}
                              {branchName && <span className="ml-1.5 font-normal text-muted">{branchName}</span>}
                              {location.reserved && (
                                <span className="ml-1.5 rounded-[6px] border border-accent/50 bg-warning-soft px-1.5 py-0.5 text-xs font-bold text-warning">
                                  {t("product.reserved")}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-1.5 font-mono text-muted">{location.inveCode || "-"}</td>
                            <td className="px-3 py-1.5 font-mono font-semibold text-ink">{location.locaCode || "-"}</td>
                            <td
                              className={`px-3 py-1.5 text-right font-mono font-bold whitespace-nowrap ${
                                location.reserved ? "text-warning" : "text-success"
                              }`}
                            >
                              {formatNumber(location.quantity)}
                              {product.unitName && (
                                <span className="ml-1 font-sans text-xs font-semibold text-muted">{product.unitName}</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <ShipmentTimeline shipments={product.shipments ?? []} />
          </div>

          {/* Full Specifications */}
          {product.features && (
            <div className="mt-6 pt-4 border-t border-line">
              <h4 className="text-sm font-bold text-brand uppercase tracking-wide mb-2 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5" />
                <span>{t("modal.features")}</span>
              </h4>
              <div className="p-4 bg-surface-soft border border-line rounded-[16px] text-sm text-ink whitespace-pre-line leading-relaxed font-sans">
                {product.features}
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 border-t border-line flex items-center justify-between bg-surface-soft">
          <div className="text-sm text-muted">
            {product.now ? t("modal.synced", { date: product.now }) : t("modal.connected")}
          </div>
          <div className="flex items-center gap-3">
            {product.url && (
              <a
                href={product.url}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 bg-[#0c7255] hover:bg-[#095a43] text-white rounded-[12px] text-sm font-bold flex items-center gap-1.5 transition-colors shadow-2xs"
              >
                <span>{t("modal.viewOnWeb")}</span>
                <ExternalLink className="w-3.5 h-3.5 text-accent" />
              </a>
            )}
            <button
              onClick={onClose}
              className="px-4 py-2 bg-surface border border-line hover:bg-surface-soft rounded-[12px] text-sm font-bold text-ink cursor-pointer transition-colors"
            >
              {t("modal.close")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
