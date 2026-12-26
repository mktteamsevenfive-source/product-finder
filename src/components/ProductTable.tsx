"use client";

import React, { useState } from "react";
import { Product } from "@/lib/types";
import { Eye, ExternalLink, Copy, Check, AlertTriangle } from "lucide-react";
import { useI18n } from "@/lib/i18n";

interface ProductTableProps {
  products: Product[];
  onOpenModal: (product: Product) => void;
  discount?: number;
}

export function ProductTable({ products, onOpenModal, discount = 0 }: ProductTableProps) {
  const { t } = useI18n();
  const [copiedSku, setCopiedSku] = useState<string | null>(null);

  const formatNumber = (val: number | undefined) => {
    const n = Number(val || 0);
    return n.toLocaleString("en-GB", { maximumFractionDigits: 2 });
  };

  const handleCopySku = (e: React.MouseEvent, sku: string) => {
    e.stopPropagation();
    if (!sku) return;
    navigator.clipboard.writeText(sku);
    setCopiedSku(sku);
    setTimeout(() => setCopiedSku(null), 1800);
  };

  return (
    <div
      style={{
        boxShadow: "var(--shadow)",
        borderRadius: "var(--radius-xl)",
      }}
      className="bg-surface border border-line overflow-hidden transition-all"
    >
      <div className="overflow-x-auto custom-scrollbar">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-surface-soft border-b border-line text-heading font-bold uppercase tracking-wider text-[11px]">
              <th className="py-3 px-3 w-14 text-center">{t("table.image")}</th>
              <th className="py-3 px-3 min-w-[140px]">{t("table.sku")}</th>
              <th className="py-3 px-3 min-w-[280px]">{t("table.product")}</th>
              <th className="py-3 px-3 min-w-[110px]">{t("table.brand")}</th>
              {/* 5 Branches */}
              <th className="py-3 px-2 text-center w-14 text-heading bg-surface-muted/60">NI</th>
              <th className="py-3 px-2 text-center w-14 text-heading bg-surface-muted/60">SH</th>
              <th className="py-3 px-2 text-center w-14 text-heading bg-surface-muted/60">PK</th>
              <th className="py-3 px-2 text-center w-14 text-heading bg-surface-muted/60">SM</th>
              <th
                className="py-3 px-2 text-center w-14 text-heading bg-surface-muted/60"
                title={t("product.imperfectStock")}
              >
                04
              </th>
              <th className="py-3 px-3 text-center min-w-[90px] text-brand">{t("product.totalStock")}</th>
              <th className="py-3 px-3 text-center min-w-[80px]">{t("product.incoming")}</th>
              <th className="py-3 px-3 text-right min-w-[120px]">
                {discount > 0 ? (
                  <span className="text-brand font-extrabold">{t("table.priceDiscounted", { discount })}</span>
                ) : (
                  <span>{t("table.priceExVat")}</span>
                )}
              </th>
              <th className="py-3 px-3 text-center w-20">{t("table.action")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line/60">
            {products.map((p, idx) => {
              const sku = p.goodCode || String(p.goodId);
              const isCopied = copiedSku === sku;
              const hasStock = p.totalStock > 0;
              const hasIncoming = p.incoming > 0;

              const originalPrice = p.price || 0;
              const hasDiscount = discount > 0 && originalPrice > 0;
              const discountedPrice = hasDiscount
                ? Math.round(originalPrice * (1 - discount / 100))
                : originalPrice;

              return (
                <tr
                  key={p.goodId || idx}
                  onClick={() => onOpenModal(p)}
                  className="hover:bg-brand-soft/40 transition-colors cursor-pointer group"
                >
                  {/* Thumbnail Image */}
                  <td className="py-2.5 px-3 text-center">
                    <div className="light-scope w-11 h-11 mx-auto rounded-[10px] border border-line bg-surface flex items-center justify-center overflow-hidden p-0.5 group-hover:border-brand/40 transition-colors">
                      {p.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={p.image}
                          alt={p.goodName}
                          loading="lazy"
                          className="max-h-full max-w-full object-contain"
                        />
                      ) : (
                        <span className="text-[9px] text-muted">{t("product.noImageShort")}</span>
                      )}
                    </div>
                  </td>

                  {/* SKU with Copy button */}
                  <td className="py-2.5 px-3 font-mono font-bold text-ink">
                    <div className="flex items-center gap-1.5">
                      <span className="text-brand font-bold hover:underline">
                        {sku}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => handleCopySku(e, sku)}
                        className={`p-1 rounded-[6px] transition-colors ${
                          isCopied
                            ? "bg-success-soft text-success"
                            : "text-muted hover:text-brand hover:bg-brand-soft"
                        }`}
                        title={t("product.copySku")}
                      >
                        {isCopied ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                    {p.status && (
                      <span className="inline-flex items-center gap-0.5 mt-0.5 px-1.5 py-0.2 rounded text-[10px] font-semibold bg-danger-soft text-danger border border-danger/20">
                        <AlertTriangle className="w-2.5 h-2.5" />
                        {p.status}
                      </span>
                    )}
                  </td>

                  {/* Product Title & Winspeed Name */}
                  <td className="py-2.5 px-3">
                    <div className="font-semibold text-ink line-clamp-1 group-hover:text-brand transition-colors" title={p.title || p.goodName}>
                      {p.title || p.goodName}
                    </div>
                    {p.goodName && p.goodName !== p.title && (
                      <div className="text-[11px] text-muted line-clamp-1 mt-0.5 font-normal">
                        <span className="text-muted/70">Winspeed: </span>
                        {p.goodName}
                      </div>
                    )}
                  </td>

                  {/* Brand & Type */}
                  <td className="py-2.5 px-3">
                    <div className="font-bold text-warning text-[11px] uppercase tracking-wide">
                      {p.brand || "SEVENFIVE"}
                    </div>
                    <div className="text-[10px] text-muted mt-0.5">
                      {p.productType || "Equipment"}
                    </div>
                  </td>

                  {/* NI Branch */}
                  <td className="py-2.5 px-2 text-center">
                    <span
                      className={`inline-block px-1.5 py-0.5 rounded-[6px] font-mono font-medium ${
                        p.stockNI > 0
                          ? "bg-success-soft text-success font-bold border border-success/20"
                          : "text-muted/40"
                      }`}
                    >
                      {p.stockNI > 0 ? formatNumber(p.stockNI) : "-"}
                    </span>
                  </td>

                  {/* SH Branch */}
                  <td className="py-2.5 px-2 text-center">
                    <span
                      className={`inline-block px-1.5 py-0.5 rounded-[6px] font-mono font-medium ${
                        p.stockSH > 0
                          ? "bg-success-soft text-success font-bold border border-success/20"
                          : "text-muted/40"
                      }`}
                    >
                      {p.stockSH > 0 ? formatNumber(p.stockSH) : "-"}
                    </span>
                  </td>

                  {/* PK Branch */}
                  <td className="py-2.5 px-2 text-center">
                    <span
                      className={`inline-block px-1.5 py-0.5 rounded-[6px] font-mono font-medium ${
                        p.stockPK > 0
                          ? "bg-success-soft text-success font-bold border border-success/20"
                          : "text-muted/40"
                      }`}
                    >
                      {p.stockPK > 0 ? formatNumber(p.stockPK) : "-"}
                    </span>
                  </td>

                  {/* SM Branch */}
                  <td className="py-2.5 px-2 text-center">
                    <span
                      className={`inline-block px-1.5 py-0.5 rounded-[6px] font-mono font-medium ${
                        p.stockSM > 0
                          ? "bg-success-soft text-success font-bold border border-success/20"
                          : "text-muted/40"
                      }`}
                    >
                      {p.stockSM > 0 ? formatNumber(p.stockSM) : "-"}
                    </span>
                  </td>

                  {/* 04 Branch */}
                  <td className="py-2.5 px-2 text-center">
                    <span
                      className={`inline-block px-1.5 py-0.5 rounded-[6px] font-mono font-medium ${
                        p.stock04 > 0
                          ? "bg-success-soft text-success font-bold border border-success/20"
                          : "text-muted/40"
                      }`}
                    >
                      {p.stock04 > 0 ? formatNumber(p.stock04) : "-"}
                    </span>
                  </td>

                  {/* Total Stock */}
                  <td className="py-2.5 px-3 text-center">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold font-mono ${
                        hasStock
                          ? "bg-success-soft text-success border border-success/30"
                          : "bg-surface-soft text-muted/60"
                      }`}
                    >
                      {formatNumber(p.totalStock)}
                    </span>
                  </td>

                  {/* Incoming */}
                  <td className="py-2.5 px-3 text-center">
                    {hasIncoming ? (
                      <span
                        className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold font-mono bg-info-soft text-info border border-info-line"
                        title={t("product.incomingHint")}
                        aria-label={t("product.incomingAria", { count: formatNumber(p.incoming) })}
                      >
                        {formatNumber(p.incoming)}
                      </span>
                    ) : (
                      <span className="text-muted/40">-</span>
                    )}
                  </td>

                  {/* Price with Discount */}
                  <td className="py-2.5 px-3 text-right">
                    {hasDiscount ? (
                      <div>
                        <div className="font-extrabold text-brand font-mono text-[13px]">
                          ฿{formatNumber(discountedPrice)}
                        </div>
                        <div className="text-[10px] text-muted line-through font-mono">
                          ฿{formatNumber(originalPrice)}
                        </div>
                      </div>
                    ) : (
                      <span className="font-bold text-ink font-mono text-[13px]">
                        {originalPrice ? `฿${formatNumber(originalPrice)}` : "-"}
                      </span>
                    )}
                  </td>

                  {/* Action buttons */}
                  <td className="py-2.5 px-3 text-center">
                    <div className="flex items-center justify-center gap-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenModal(p);
                        }}
                        className="p-1.5 rounded-[8px] text-muted hover:text-brand hover:bg-brand-soft transition-colors"
                        title={t("product.viewDetails")}
                        aria-label={t("product.viewDetailsOf", { name: p.title || p.goodName })}
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                      {p.url && (
                        <a
                          href={p.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="p-1.5 rounded-[8px] text-muted hover:text-accent hover:bg-warning-soft transition-colors"
                          title={t("product.openWebsite")}
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
