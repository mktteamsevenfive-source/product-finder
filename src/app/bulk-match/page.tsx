"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Header } from "@/components/Header";
import { Product, ProductTypeFilter } from "@/lib/types";
import { fetchWithAuthRetry } from "@/lib/client-auth";
import { msg, useI18n, type Message } from "@/lib/i18n";
import { rankCatalogSearchProducts } from "@/lib/bulk-match";
import { rankProductsByImageSimilarity } from "@/lib/image-similarity";
import {
  BulkSheetRow,
  CellValue,
  ParsedBulkSheet,
  parseBulkWorkbook,
} from "@/lib/bulk-sheet-parser";
import {
  CloudUpload,
  Copy,
  Download,
  Eye,
  FileText,
  Filter,
  Loader2,
  Search,
  X,
} from "lucide-react";
import * as XLSX from "xlsx";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";

type UploadRow = BulkSheetRow & { sourceImage?: string | null };

interface MatchRow extends UploadRow {
  matches: Product[];
  matchScores?: Array<{ goodId: number; score: number; confidence: "high" | "medium" | "low"; matchedKeywords: string[]; conflictingSpecs: string[] }>;
  totalCount: number;
  selectedGoodId: number | null;
  skipped: boolean;
  sourceImage: string | null;
  error?: string;
}

type BulkResultRow = Omit<MatchRow, "sourceName" | "selectedGoodId" | "skipped"> & {
  productQuery: string;
  autoMatchedGoodId?: number | null;
  matchScores?: Array<{ goodId: number; score: number; confidence: "high" | "medium" | "low"; matchedKeywords: string[]; conflictingSpecs: string[] }>;
};

function money(value: number) {
  return Number(value || 0).toLocaleString("en-GB", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function selectedProduct(row: MatchRow) {
  if (!row.selectedGoodId) return null;
  return row.matches.find((product) => product.goodId === row.selectedGoodId) || null;
}

function existingTemplateMatchCount(sheet: ParsedBulkSheet) {
  return sheet.template === "supplier-quotation"
    ? sheet.rows.filter((row) => row.sku.trim()).length
    : 0;
}

async function imageAsDataUrl(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Image download failed");
  const blob = await response.blob();
  const extension = blob.type.includes("png") ? "png" : blob.type.includes("jpeg") ? "jpeg" : null;
  if (!extension) throw new Error("Unsupported image format");

  const base64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  return { base64, extension } as const;
}

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

function prioritizePrimaryNameMatches(query: string, products: Product[]) {
  const tokens = query
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!tokens.length) return products;

  const directMatches = products.filter((product) => {
    const primaryWords = [
      product.goodCode,
      product.goodName,
      product.title,
      product.category1,
      product.category2,
      product.mainCategory,
      product.subCategory,
    ].join(" ").toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").split(/\s+/);
    const stem = (word: string) => word.endsWith("es") ? word.slice(0, -2) : word.endsWith("s") ? word.slice(0, -1) : word;
    return tokens.every((token) => primaryWords.some((word) => word === token || stem(word) === stem(token)));
  });

  return directMatches.length ? directMatches : products;
}

function imageBufferToDataUrl(buffer: Uint8Array, extension: string) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error);
    const mimeType = extension === "jpg" ? "image/jpeg" : `image/${extension}`;
    reader.readAsDataURL(new Blob([buffer as BlobPart], { type: mimeType }));
  });
}

function readLegacyXlsImages(buffer: ArrayBuffer, sheetName: string) {
  const compoundFile = XLSX.CFB.read(buffer, { type: "array" });
  const workbookStream = XLSX.CFB.find(compoundFile, "Workbook") || XLSX.CFB.find(compoundFile, "Book");
  if (!workbookStream?.content) return new Map<number, string>();

  const records: Array<{ id: number; data: Uint8Array }> = [];
  const stream = workbookStream.content as Uint8Array;
  for (let offset = 0; offset + 4 <= stream.length;) {
    const id = stream[offset] | (stream[offset + 1] << 8);
    const length = stream[offset + 2] | (stream[offset + 3] << 8);
    const end = offset + 4 + length;
    if (end > stream.length) break;
    records.push({ id, data: stream.subarray(offset + 4, end) });
    offset = end;
  }

  const biffVersion = records.find((record) => record.id === 0x0009 || record.id === 0x0209)?.id;
  if (biffVersion !== 0x0809) return new Map<number, string>();
  const boundsheet = records.find((record) => {
    if (record.id !== 0x0085 || record.data.length < 8) return false;
    const nameLength = record.data[6];
    const isUnicode = Boolean(record.data[7] & 1);
    const nameBytes = record.data.subarray(8, 8 + nameLength * (isUnicode ? 2 : 1));
    const name = isUnicode
      ? new TextDecoder("utf-16le").decode(nameBytes)
      : String.fromCharCode(...nameBytes);
    return name === sheetName;
  });
  if (!boundsheet) return new Map<number, string>();

  const sheetOffset = (boundsheet.data[0] | boundsheet.data[1] << 8 | boundsheet.data[2] << 16 | boundsheet.data[3] << 24) >>> 0;
  let inSheet = false;
  let inDrawingGroup = false;
  const images = new Map<number, string>();
  let drawingGroup: Uint8Array | null = null;
  let drawingGroupImages: Uint8Array[] = [];
  let drawingImageIndex = 0;
  for (const record of records) {
    if (record.id === 0x0085 && record.data.length >= 4) {
      inSheet = ((record.data[0] | record.data[1] << 8 | record.data[2] << 16 | record.data[3] << 24) >>> 0) === sheetOffset;
      continue;
    }
    if (record.id === 0x00EB) {
      inDrawingGroup = true;
      drawingGroup = record.data;
      drawingGroupImages = [];
      drawingImageIndex = 0;
      continue;
    }
    if (inDrawingGroup && record.id === 0x003C) {
      const previousGroup = drawingGroup;
      const joined: Uint8Array = new Uint8Array((previousGroup?.length || 0) + record.data.length);
      if (previousGroup) joined.set(previousGroup);
      joined.set(record.data, previousGroup?.length || 0);
      drawingGroup = joined;
      continue;
    }
    if (inDrawingGroup && record.id === 0x00EC && drawingGroup) {
      inDrawingGroup = false;
      for (let offset = 0; offset + 3 < drawingGroup.length; offset += 1) {
        if (drawingGroup[offset] !== 0xff || drawingGroup[offset + 1] !== 0xd8 || drawingGroup[offset + 2] !== 0xff) continue;
        if (drawingGroup[offset + 3] !== 0xe0 && drawingGroup[offset + 3] !== 0xdb) continue;
        let end = offset + 3;
        while (end + 1 < drawingGroup.length && !(drawingGroup[end] === 0xff && drawingGroup[end + 1] === 0xd9)) end += 1;
        if (end + 1 < drawingGroup.length) {
          drawingGroupImages.push(drawingGroup.subarray(offset, end + 2));
          offset = end + 1;
        }
      }
    }
    if (!inSheet || record.id !== 0x00EC) continue;

    const drawing = record.data;
    const imagePathMatch = /\/xl\/media\/image\d+\.jpe?g/i.exec(new TextDecoder("utf-16le").decode(drawing));
    let clientAnchor = -1;
    for (let i = 0; i + 4 <= drawing.length; i += 1) {
      if (drawing[i] === 0x10 && drawing[i + 1] === 0xf0 && drawing[i + 2] === 0x12 && drawing[i + 3] === 0x00) {
        clientAnchor = i;
        break;
      }
    }
    if (clientAnchor >= 0 && clientAnchor + 20 <= drawing.length) {
      const row = drawing[clientAnchor + 4] | drawing[clientAnchor + 5] << 8;
      const path = imagePathMatch?.[0];
      if (path && !images.has(row + 1)) {
        const imageBytes = drawingGroupImages[drawingImageIndex];
        drawingImageIndex += 1;
        if (imageBytes) {
          let binary = "";
          for (let i = 0; i < imageBytes.length; i += 0x8000) {
            binary += String.fromCharCode(...imageBytes.subarray(i, i + 0x8000));
          }
          images.set(row + 1, `data:image/jpeg;base64,${btoa(binary)}`);
        }
      }
    }
  }
  return images;
}

export default function BulkMatchPage() {
  const { t, render } = useI18n();
  const [rows, setRows] = useState<MatchRow[]>([]);
  const [fileName, setFileName] = useState("");
  const [sheets, setSheets] = useState<ParsedBulkSheet[]>([]);
  const [selectedSheetName, setSelectedSheetName] = useState("");
  const [selectedSheetId, setSelectedSheetId] = useState("");
  const [status, setStatus] = useState<Message | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [inStockOnly, setInStockOnly] = useState(false);
  const [productTypes, setProductTypes] = useState<ProductTypeFilter[]>(["equipment", "other"]);
  const [isDragging, setIsDragging] = useState(false);
  const [rowFilter, setRowFilter] = useState<"all" | "review" | "selected" | "skipped">("all");
  const [rowFilterSnapshot, setRowFilterSnapshot] = useState<string[] | null>(null);
  const [catalogQueries, setCatalogQueries] = useState<Record<string, string>>({});
  const [catalogResults, setCatalogResults] = useState<Record<string, Product[]>>({});
  const [catalogImageScores, setCatalogImageScores] = useState<Record<string, Record<number, number>>>({});
  const [catalogSearching, setCatalogSearching] = useState<Record<string, boolean>>({});
  const [catalogErrors, setCatalogErrors] = useState<Record<string, string>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [activeCatalogRowId, setActiveCatalogRowId] = useState<string | null>(null);
  const [catalogDropdownRect, setCatalogDropdownRect] = useState<{ left: number; top: number; width: number; maxHeight: number } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const sourceWorkbookBufferRef = useRef<ArrayBuffer | null>(null);
  const catalogInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const catalogDropdownRef = useRef<HTMLDivElement>(null);
  const catalogTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const catalogRequestIdsRef = useRef<Record<string, number>>({});

  useEffect(() => () => {
    Object.values(catalogTimersRef.current).forEach(clearTimeout);
  }, []);

  const positionCatalogDropdown = (rowId: string) => {
    const input = catalogInputRefs.current[rowId];
    if (!input) return;
    const rect = input.parentElement?.getBoundingClientRect() || input.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const openBelow = spaceBelow >= Math.min(240, window.innerHeight * 0.35);
    const top = openBelow
      ? rect.bottom + 4
      : Math.max(8, rect.top - Math.min(window.innerHeight - 24, rect.top - 16));
    const maxHeight = openBelow
      ? spaceBelow - 4
      : Math.max(120, rect.top - top - 4);
    setCatalogDropdownRect({
      left: Math.max(8, Math.min(rect.left, window.innerWidth - rect.width - 8)),
      top,
      width: Math.min(rect.width, window.innerWidth - 16),
      maxHeight,
    });
  };

  useEffect(() => {
    if (!activeCatalogRowId) return;
    const reposition = () => positionCatalogDropdown(activeCatalogRowId);
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setActiveCatalogRowId(null);
        setCatalogDropdownRect(null);
      }
    };
    const closeOnOutsideClick = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (catalogDropdownRef.current?.contains(target) || catalogInputRefs.current[activeCatalogRowId]?.parentElement?.contains(target)) return;
      setActiveCatalogRowId(null);
      setCatalogDropdownRect(null);
    };
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    window.addEventListener("keydown", closeOnEscape);
    document.addEventListener("pointerdown", closeOnOutsideClick);
    return () => {
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
      window.removeEventListener("keydown", closeOnEscape);
      document.removeEventListener("pointerdown", closeOnOutsideClick);
    };
  }, [activeCatalogRowId]);

  const selectedCount = rows.filter((row) => Boolean(selectedProduct(row))).length;
  const skippedCount = rows.filter((row) => row.skipped).length;
  const reviewCount = rows.length - selectedCount - skippedCount;
  const filteredRows = rows.filter((row) => {
    if (rowFilter !== "all" && rowFilterSnapshot) return rowFilterSnapshot.includes(row.id);
    if (rowFilter === "selected") return Boolean(selectedProduct(row));
    if (rowFilter === "skipped") return row.skipped;
    if (rowFilter === "review") return !selectedProduct(row) && !row.skipped;
    return true;
  });

  const selectedRows = useMemo(
    () =>
      rows
        .map((row) => ({ row, product: selectedProduct(row) }))
        .filter((item): item is { row: MatchRow; product: Product } => Boolean(item.product)),
    [rows]
  );
  const grandTotal = selectedRows.reduce(
    (sum, item) => sum + item.row.quantity * item.product.price,
    0
  );

  const changeRowFilter = (filter: "all" | "review" | "selected" | "skipped") => {
    setRowFilter(filter);
    if (filter === "all") {
      setRowFilterSnapshot(null);
      return;
    }
    setRowFilterSnapshot(rows.filter((row) => {
      if (filter === "selected") return Boolean(selectedProduct(row));
      if (filter === "skipped") return row.skipped;
      return !selectedProduct(row) && !row.skipped;
    }).map((row) => row.id));
  };

  const copyText = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((current) => current === key ? null : current), 1600);
    } catch {
      setStatus(msg("bulk.copyFailed"));
    }
  };

  const matchRows = async (sourceRows: UploadRow[], sheetName: string, existingMatchCount = 0, verifyExistingSkus = false) => {
    if (!sourceRows.length) {
      setRows([]);
      setStatus(msg("bulk.allMatched"));
      return;
    }
    // Keep each production request short enough for serverless/runtime limits.
    const batchSize = 20;
    const batches = Array.from({ length: Math.ceil(sourceRows.length / batchSize) }, (_, index) =>
      sourceRows.slice(index * batchSize, (index + 1) * batchSize)
    );
    setRows([]);
    const rowsNeedingSearch = sourceRows.length - existingMatchCount;
    setStatus(existingMatchCount
      ? msg("bulk.startSearchWithExisting", { count: rowsNeedingSearch, existing: existingMatchCount, sheet: sheetName })
      : msg("bulk.startSearch", { count: rowsNeedingSearch, sheet: sheetName }));
    setIsLoading(true);
    try {
      const results: BulkResultRow[] = [];
      for (const [index, batch] of batches.entries()) {
        setStatus(msg("bulk.batchProgress", { index: index + 1, total: batches.length }));
        const response = await fetchWithAuthRetry("/api/bulk-match", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            inStockOnly,
            productTypes,
            items: batch.map((row) => ({
              id: row.id,
              productQuery: row.sourceName,
              billName: row.billName,
              sku: row.sku,
              verifyExistingSku: verifyExistingSkus && Boolean(row.sku.trim()),
              specQuery: row.specQuery,
              quantity: row.quantity,
            })),
          }),
        });
        const responseText = await response.text();
        let data: { message?: string; results?: BulkResultRow[] };
        try {
          data = JSON.parse(responseText) as { message?: string; results?: BulkResultRow[] };
        } catch {
          const responseSnippet = responseText.replace(/\s+/g, " ").trim().slice(0, 180);
          throw new Error(`Bulk match service returned a non-JSON response (HTTP ${response.status}): ${responseSnippet || "empty response"}`);
        }
        if (!response.ok) throw new Error(data.message || `Bulk match failed (HTTP ${response.status}).`);
        results.push(...(data.results || []));

        const completedRows: MatchRow[] = results.map((result) => ({
          ...result,
          sourceName: result.productQuery,
          sourceImage: sourceRows.find((row) => row.id === result.id)?.sourceImage || null,
          selectedGoodId: result.autoMatchedGoodId ?? null,
          skipped: false,
        }));
        setRows(completedRows);
      }

      const nextRows: MatchRow[] = results.map((result) => ({
        ...result,
        sourceName: result.productQuery,
        sourceImage: sourceRows.find((row) => row.id === result.id)?.sourceImage || null,
        selectedGoodId: result.autoMatchedGoodId ?? null,
        skipped: false,
      }));
      setRows(nextRows);
      const errorCount = nextRows.filter((row) => row.error).length;
      setStatus([
        msg("bulk.done", { count: nextRows.length, sheet: sheetName }),
        ...(existingMatchCount ? [msg("bulk.doneExisting", { count: existingMatchCount })] : []),
        ...(errorCount ? [msg("bulk.doneErrors", { count: errorCount })] : []),
      ]);
    } catch (err: unknown) {
      setStatus(err instanceof Error ? { text: err.message } : msg("bulk.matchFailed"));
    } finally {
      setIsLoading(false);
    }
  };

  const handleFile = async (file: File) => {
    setFileName(file.name);
    setRows([]);
    setIsPreviewOpen(false);
    setSheets([]);
    setSelectedSheetName("");
    setSelectedSheetId("");
    setRowFilter("all");
    setRowFilterSnapshot(null);
    setStatus(msg("bulk.readingFile"));

    try {
      const buffer = await file.arrayBuffer();
      sourceWorkbookBufferRef.current = buffer;
      const workbook = XLSX.read(buffer, { type: "array" });
      const isLegacyXls = /^xls$/i.test(file.name.split(".").pop() || "");
      const legacyImagesBySheet = new Map<string, Map<number, string>>();
      const parsedSheets = parseBulkWorkbook(
        workbook.SheetNames.map((name) => ({
          name,
          rows: XLSX.utils.sheet_to_json<CellValue[]>(workbook.Sheets[name], {
            header: 1,
            defval: "",
          }),
        })),
        true
      );

      let imageWorkbook: import("exceljs").Workbook | null = null;
      try {
        if (isLegacyXls) {
          for (const name of workbook.SheetNames) {
            legacyImagesBySheet.set(name, readLegacyXlsImages(buffer, name));
          }
        } else {
          const ExcelJS = await import("exceljs");
          imageWorkbook = new ExcelJS.Workbook();
          await imageWorkbook.xlsx.load(buffer);
        }
      } catch (imageReadError) {
        console.warn("Could not read embedded workbook images; continuing with item data.", imageReadError);
      }
      for (const parsedSheet of parsedSheets) {
        const imagesByRow = new Map<number, string>();
        const matchingSourceRows = new Set(parsedSheet.rows.map((row) => row.sourceRowNumber));
        if (isLegacyXls) {
          const legacyImages = legacyImagesBySheet?.get(parsedSheet.worksheetName);
          for (const [rowNumber, dataUrl] of legacyImages || []) {
            if (matchingSourceRows.has(rowNumber)) imagesByRow.set(rowNumber, dataUrl);
          }
        }
        const worksheet = imageWorkbook?.getWorksheet(parsedSheet.worksheetName);
        const mediaDataUrls = new Map<string, string>();
        for (const image of worksheet?.getImages() || []) {
          const sourceRowNumber = image.range.tl.nativeRow + 1;
          const referenceImageColumn = parsedSheet.imageColumn ?? 3;
          if (image.range.tl.nativeCol !== referenceImageColumn) continue;
          if (!matchingSourceRows.has(sourceRowNumber)) continue;
          // Only use pictures anchored in the customer's Reference IMAGE
          // column; quotation templates can contain separate supplier photos
          // and decorative one-pixel images on the same row.
          const media = imageWorkbook?.model.media[Number(image.imageId)];
          if (!media?.buffer || imagesByRow.has(sourceRowNumber)) continue;
          const mediaKey = `${image.imageId}:${media.extension}:${(media.buffer as unknown as Uint8Array).byteLength}`;
          let dataUrl = mediaDataUrls.get(mediaKey);
          if (!dataUrl) {
            dataUrl = await imageBufferToDataUrl(media.buffer as unknown as Uint8Array, media.extension);
            mediaDataUrls.set(mediaKey, dataUrl);
          }
          imagesByRow.set(sourceRowNumber, dataUrl);
        }
        parsedSheet.rows = parsedSheet.rows.map((row) => ({
          ...row,
          sourceImage: row.sourceRowNumber ? imagesByRow.get(row.sourceRowNumber) || null : null,
        }));
      }

      if (!parsedSheets.length) {
        setStatus(msg("bulk.noUsableSheet"));
        return;
      }

      setSheets(parsedSheets);
      setSelectedSheetName(parsedSheets[0].name);
      setSelectedSheetId(parsedSheets[0].id);
      if (parsedSheets.length === 1) {
        const sheet = parsedSheets[0];
        await matchRows(sheet.rows, sheet.name, existingTemplateMatchCount(sheet), sheet.template === "supplier-quotation");
      } else {
        setStatus(msg("bulk.foundSheets", { count: parsedSheets.length }));
      }
    } catch (err: unknown) {
      setStatus(err instanceof Error ? { text: err.message } : msg("bulk.readFailed"));
    }
  };

  const updateSelection = (rowId: string, goodId: number | null) => {
    setRows((current) =>
      current.map((row) =>
        row.id === rowId ? { ...row, selectedGoodId: goodId, skipped: goodId === null } : row
      )
    );
  };

  const setSourceImage = (rowId: string, file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setStatus(msg("bulk.imageRequired"));
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setStatus(msg("bulk.imageTooLarge"));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const sourceImage = String(reader.result || "");
      setRows((current) => current.map((row) => row.id === rowId ? { ...row, sourceImage } : row));
    };
    reader.readAsDataURL(file);
  };

  const removeSourceImage = (rowId: string) => {
    setRows((current) => current.map((row) => row.id === rowId ? { ...row, sourceImage: null } : row));
  };

  const toggleSkip = (rowId: string) => {
    setRows((current) => current.map((row) => row.id === rowId
      ? { ...row, skipped: !row.skipped, selectedGoodId: row.skipped ? row.selectedGoodId : null }
      : row));
  };

  const skipAllPending = () => {
    Object.values(catalogTimersRef.current).forEach(clearTimeout);
    catalogTimersRef.current = {};
    rows.forEach((row) => {
      catalogRequestIdsRef.current[row.id] = (catalogRequestIdsRef.current[row.id] || 0) + 1;
    });
    setRows((current) => current.map((row) =>
      selectedProduct(row) || row.skipped
        ? row
        : { ...row, selectedGoodId: null, skipped: true }
    ));
    setCatalogSearching({});
    setActiveCatalogRowId(null);
    setCatalogDropdownRect(null);
  };

  const restoreAllSkipped = () => {
    setRowFilterSnapshot(rows.filter((row) => row.skipped).map((row) => row.id));
    setRows((current) => current.map((row) => row.skipped ? { ...row, skipped: false } : row));
    setRowFilter("review");
  };

  const searchCatalog = async (rowId: string, queryValue?: string) => {
    const query = (queryValue ?? catalogQueries[rowId] ?? "").trim();
    if (!query) return;
    const requestId = (catalogRequestIdsRef.current[rowId] || 0) + 1;
    catalogRequestIdsRef.current[rowId] = requestId;
    setCatalogSearching((current) => ({ ...current, [rowId]: true }));
    setCatalogErrors((current) => ({ ...current, [rowId]: "" }));
    try {
      const pageSize = 100;
      const makeSearchUrl = (offset: number) => {
        const params = new URLSearchParams({
          productQuery: query,
          productTypes: productTypes.join(","),
          inStockOnly: String(inStockOnly),
          sortBy: "search-relevance",
          offset: String(offset),
        });
        return `/api/search?${params.toString()}`;
      };
      const firstResponse = await fetchWithAuthRetry(makeSearchUrl(0));
      const firstPage = await firstResponse.json();
      if (!firstResponse.ok) throw new Error(firstPage.message || `Catalog search failed (${firstResponse.status})`);

      const allProducts: Product[] = firstPage.products || [];
      const totalCount = Number(firstPage.totalCount ?? allProducts.length);
      for (let offset = pageSize; offset < totalCount; offset += pageSize * 4) {
        const offsets = Array.from(
          { length: Math.min(4, Math.ceil((totalCount - offset) / pageSize)) },
          (_, index) => offset + index * pageSize
        );
        const pages = await Promise.all(offsets.map(async (pageOffset) => {
          const response = await fetchWithAuthRetry(makeSearchUrl(pageOffset));
          const page = await response.json();
          if (!response.ok) throw new Error(page.message || `Catalog search failed (${response.status})`);
          return (page.products || []) as Product[];
        }));
        if (catalogRequestIdsRef.current[rowId] !== requestId) return;
        allProducts.push(...pages.flat());
      }
      if (catalogRequestIdsRef.current[rowId] === requestId) {
        const textRanked = prioritizePrimaryNameMatches(query, rankCatalogSearchProducts(query, allProducts));
        const sourceImage = rows.find((row) => row.id === rowId)?.sourceImage;
        // Image similarity should reorder strong text matches, not promote an
        // unrelated product from the entire broad full-text result set.
        const imageCandidateCount = Math.min(50, textRanked.length);
        const imageRanked = await rankProductsByImageSimilarity(sourceImage, textRanked.slice(0, imageCandidateCount));
        if (catalogRequestIdsRef.current[rowId] !== requestId) return;
        setCatalogResults((current) => ({ ...current, [rowId]: [...imageRanked.products, ...textRanked.slice(imageCandidateCount)] }));
        setCatalogImageScores((current) => ({ ...current, [rowId]: imageRanked.scores }));
      }
    } catch (error: unknown) {
      if (catalogRequestIdsRef.current[rowId] === requestId) {
        setCatalogResults((current) => ({ ...current, [rowId]: [] }));
        setCatalogErrors((current) => ({ ...current, [rowId]: error instanceof Error ? error.message : t("bulk.catalogFailed") }));
      }
    } finally {
      if (catalogRequestIdsRef.current[rowId] === requestId) {
        setCatalogSearching((current) => ({ ...current, [rowId]: false }));
      }
    }
  };

  const updateCatalogQuery = (rowId: string, value: string) => {
    setCatalogQueries((current) => ({ ...current, [rowId]: value }));
    setCatalogErrors((current) => ({ ...current, [rowId]: "" }));
    catalogRequestIdsRef.current[rowId] = (catalogRequestIdsRef.current[rowId] || 0) + 1;
    if (catalogTimersRef.current[rowId]) clearTimeout(catalogTimersRef.current[rowId]);
    const query = value.trim().toLocaleLowerCase();
    const immediateMatches = query.length < 2
      ? []
      : rows.find((row) => row.id === rowId)?.matches.filter((product) =>
          [product.goodCode, product.title, product.goodName, product.brand]
            .some((field) => field.toLocaleLowerCase().includes(query))
        ) || [];
    setCatalogResults((current) => ({ ...current, [rowId]: immediateMatches }));
    setCatalogImageScores((current) => ({ ...current, [rowId]: {} }));
    setCatalogSearching((current) => ({ ...current, [rowId]: query.length >= 2 }));
    if (query.length < 2) return;
    catalogTimersRef.current[rowId] = setTimeout(() => {
      void searchCatalog(rowId, value);
    }, 120);
  };

  const chooseCatalogProduct = (rowId: string, product: Product) => {
    if (catalogTimersRef.current[rowId]) clearTimeout(catalogTimersRef.current[rowId]);
    catalogRequestIdsRef.current[rowId] = (catalogRequestIdsRef.current[rowId] || 0) + 1;
    setCatalogSearching((current) => ({ ...current, [rowId]: false }));
    setActiveCatalogRowId(null);
    setCatalogDropdownRect(null);
    setRows((current) => current.map((row) => row.id === rowId
      ? { ...row, matches: [product, ...row.matches.filter((match) => match.goodId !== product.goodId)], selectedGoodId: product.goodId, skipped: false }
      : row));
    setCatalogResults((current) => ({ ...current, [rowId]: [] }));
  };

  const exportExcel = async () => {
    setIsExporting(true);
    try {
      const ExcelJS = await import("exceljs");
      const sourceSheet = sheets.find((sheet) => sheet.id === selectedSheetId);
      if (sourceWorkbookBufferRef.current && sourceSheet?.worksheetName && rows.some((row) => row.sourceRowNumber)) {
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(sourceWorkbookBufferRef.current);
        const worksheet = workbook.getWorksheet(sourceSheet.worksheetName);
        const modelHeader = String(worksheet?.getRow(3).getCell(5).value || "").trim().toLocaleUpperCase();
        const descriptionHeader = String(worksheet?.getRow(3).getCell(6).value || "").trim().toLocaleUpperCase();
        if (worksheet && modelHeader === "MODEL" && descriptionHeader === "DESCRIPTION") {
          worksheet.getColumn(7).width = Math.max(worksheet.getColumn(7).width || 0, 26);
          const imageJobs: Array<Promise<void>> = [];
          rows.forEach((row) => {
            const sourceRowNumber = row.sourceRowNumber;
            if (!sourceRowNumber) return;
            const product = selectedProduct(row);
            if (!product) return;
            const excelRow = worksheet.getRow(sourceRowNumber);
            excelRow.height = Math.max(excelRow.height || 0, 100);
            excelRow.getCell(5).value = product.goodCode;
            excelRow.getCell(6).value = product.title || product.goodName;
            excelRow.getCell(8).value = product.price;
            excelRow.getCell(9).value = {
              formula: `C${sourceRowNumber}*H${sourceRowNumber}`,
              result: row.quantity * product.price,
            };
            excelRow.getCell(8).numFmt = "#,##0.00";
            excelRow.getCell(9).numFmt = "#,##0.00";
            if (product.url) {
              excelRow.getCell(6).value = {
                text: product.title || product.goodName,
                hyperlink: product.url,
              };
              excelRow.getCell(6).font = { color: { argb: "FF0563C1" }, underline: true };
            }
            if (product.image) {
              const imageAlreadyInCell = worksheet.getImages().some((image) =>
                image.range.tl.nativeRow === sourceRowNumber - 1 && image.range.tl.nativeCol === 6
              );
              if (!imageAlreadyInCell) {
                imageJobs.push(imageAsDataUrl(product.image).then(({ base64, extension }) => {
                  const imageId = workbook.addImage({ base64, extension });
                  worksheet.addImage(imageId, {
                    tl: { col: 6.12, row: sourceRowNumber - 0.92 },
                    ext: { width: 160, height: 112 },
                    editAs: "oneCell",
                  });
                }).catch(() => {
                  excelRow.getCell(7).value = { text: "Open image", hyperlink: product.image };
                  excelRow.getCell(7).font = { color: { argb: "FF0563C1" }, underline: true };
                }));
              }
            }
          });
          await Promise.all(imageJobs);
          const buffer = await workbook.xlsx.writeBuffer();
          const baseName = fileName.replace(/\.xlsx?$/i, "") || "quotation";
          downloadBlob(
            new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
            `${baseName}-matched.xlsx`
          );
          return;
        }
      }

      const workbook = new ExcelJS.Workbook();
      workbook.creator = "Sevenfive Product Finder";
      workbook.created = new Date();

      const worksheet = workbook.addWorksheet("Quotation", {
        views: [{ state: "frozen", ySplit: 2 }],
        pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1 },
      });
      worksheet.columns = [
        { key: "no", width: 7 },
        { key: "description", width: 25 },
        { key: "sku", width: 22 },
        { key: "specification", width: 42 },
        { key: "quantity", width: 10 },
        { key: "matched", width: 40 },
        { key: "picture", width: 26 },
        { key: "unitPrice", width: 15 },
        { key: "totalPrice", width: 17 },
      ];

      worksheet.mergeCells("A1:I1");
      const titleCell = worksheet.getCell("A1");
      titleCell.value = `${fileName || "Bulk product match"}${selectedSheetName ? ` - ${selectedSheetName}` : ""}`;
      titleCell.font = { bold: true, size: 12 };
      titleCell.alignment = { vertical: "middle", horizontal: "left" };
      titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF2F2F2" } };
      worksheet.getRow(1).height = 24;

      const header = worksheet.getRow(2);
      header.values = [
        "No.",
        "Description",
        "SKU",
        "Specification",
        "Qty",
        "Matched product / SKU",
        "Picture",
        "Unit Price",
        "Total Price",
      ];
      header.height = 28;
      header.font = { bold: true };
      header.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
      header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFD9D9D9" } };

      const thinBorder = {
        top: { style: "thin" as const, color: { argb: "FF000000" } },
        left: { style: "thin" as const, color: { argb: "FF000000" } },
        bottom: { style: "thin" as const, color: { argb: "FF000000" } },
        right: { style: "thin" as const, color: { argb: "FF000000" } },
      };

      const imageJobs: Array<Promise<void>> = [];
      rows.forEach((row, index) => {
        const product = selectedProduct(row);
        const excelRow = worksheet.addRow({
          no: index + 1,
          description: row.sourceName,
          sku: row.sku || product?.goodCode || "",
          specification: row.specQuery,
          quantity: row.quantity,
          matched: product ? `${product.goodCode}\n${product.title || product.goodName}` : "",
          picture: product?.image ? "Loading image..." : "",
          unitPrice: product?.price ?? null,
        });
        excelRow.height = 118;
        excelRow.getCell(9).value = product
          ? { formula: `E${excelRow.number}*H${excelRow.number}`, result: row.quantity * product.price }
          : null;
        excelRow.eachCell({ includeEmpty: true }, (cell) => {
          cell.border = thinBorder;
          cell.alignment = { vertical: "middle", wrapText: true };
        });
        excelRow.getCell(1).alignment = { vertical: "middle", horizontal: "center" };
        excelRow.getCell(1).fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFFCE4D6" },
        };
        excelRow.getCell(3).alignment = { vertical: "middle", horizontal: "center" };
        excelRow.getCell(8).numFmt = "#,##0.00";
        excelRow.getCell(9).numFmt = "#,##0.00";

        if (product?.url) {
          excelRow.getCell(6).value = {
            text: `${product.goodCode}\n${product.title || product.goodName}`,
            hyperlink: product.url,
          };
          excelRow.getCell(6).font = { color: { argb: "FF0563C1" }, underline: true };
        }

        if (product?.image) {
          imageJobs.push(
            imageAsDataUrl(product.image)
              .then(({ base64, extension }) => {
                const imageId = workbook.addImage({ base64, extension });
                worksheet.addImage(imageId, {
                  tl: { col: 6.15, row: excelRow.number - 0.9 },
                  ext: { width: 160, height: 112 },
                  editAs: "oneCell",
                });
                excelRow.getCell(7).value = "";
              })
              .catch(() => {
                excelRow.getCell(7).value = { text: "Open image", hyperlink: product.image };
                excelRow.getCell(7).font = { color: { argb: "FF0563C1" }, underline: true };
                excelRow.getCell(7).alignment = { vertical: "middle", horizontal: "center" };
              })
          );
        }
      });

      await Promise.all(imageJobs);
      const totalRow = worksheet.addRow(["", "", "", "", "Grand Total", "", "", "", ""]);
      worksheet.mergeCells(totalRow.number, 1, totalRow.number, 6);
      totalRow.getCell(1).value = "Grand Total";
      totalRow.getCell(1).font = { bold: true };
      totalRow.getCell(1).alignment = { horizontal: "right" };
      totalRow.getCell(9).value = {
        formula: `SUM(I3:I${Math.max(3, totalRow.number - 1)})`,
        result: grandTotal,
      };
      totalRow.getCell(9).font = { bold: true };
      totalRow.getCell(9).numFmt = "#,##0.00";
      totalRow.eachCell({ includeEmpty: true }, (cell) => {
        cell.border = thinBorder;
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2F0D9" } };
      });

      const buffer = await workbook.xlsx.writeBuffer();
      downloadBlob(
        new Blob([buffer], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        }),
        "bulk-match-quotation.xlsx"
      );
    } finally {
      setIsExporting(false);
    }
  };

  const exportPdf = () => {
    const doc = new jsPDF({ orientation: "landscape" });
    doc.setFontSize(16);
    doc.text("Bulk Match Quotation", 14, 16);
    doc.setFontSize(10);
    doc.text(`Source: ${fileName || "-"} | Items: ${selectedRows.length} | Total: ${money(grandTotal)}`, 14, 24);
    autoTable(doc, {
      startY: 30,
      head: [["No", "Source Item", "Source SKU", "Specification", "Matched SKU", "Matched Product", "Qty", "Unit", "Stock", "Total"]],
      body: selectedRows.map(({ row, product }, index) => [
        index + 1,
        row.sourceName,
        row.sku || product.goodCode,
        row.specQuery,
        product.goodCode,
        product.title || product.goodName,
        row.quantity,
        money(product.price),
        product.totalStock,
        money(row.quantity * product.price),
      ]),
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [12, 114, 85] },
    });
    doc.save("bulk-match-quotation.pdf");
  };

  return (
    <div className="min-h-screen bg-canvas flex flex-col font-sans">
      <Header />
      <main className="mx-auto w-full max-w-[2000px] flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <div className="mx-auto max-w-[1900px]">
          <input ref={fileInputRef} type="file" accept=".xlsx,.xls,.csv" className="sr-only" disabled={isLoading} onChange={(event) => { const file = event.target.files?.[0]; if (file) void handleFile(file); event.target.value = ""; }} />
          <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-2xl font-extrabold text-heading">{t("bulk.title")}</h1>
              <p className="mt-1 text-sm text-muted">{t("bulk.subtitle")}</p>
            </div>
            {fileName && <div className="text-xs font-semibold text-muted">{t("bulk.file", { name: fileName })}</div>}
          </div>

          <nav aria-label={t("bulk.steps")} className="mb-6 grid grid-cols-3 overflow-hidden rounded-[8px] border border-line bg-surface">
            {[t("bulk.stepUpload"), t("bulk.stepMatch"), t("bulk.stepReview")].map((step, index) => {
              const active = index === (rows.length ? reviewCount === 0 ? 2 : 1 : sheets.length || isLoading ? 1 : 0);
              const complete = index === 0 && (rows.length > 0 || sheets.length > 0);
              return (
                <div key={step} className={`flex min-h-12 items-center gap-2 border-r border-line px-3 last:border-r-0 sm:px-5 ${active ? "bg-brand-soft text-brand-strong" : "text-muted"}`}>
                  <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-bold ${active || complete ? "bg-[#0c7255] text-white" : "bg-surface-muted text-muted"}`}>{complete ? "✓" : index + 1}</span>
                  <span className="text-xs font-bold sm:text-sm">{step}</span>
                </div>
              );
            })}
          </nav>

          {!rows.length && (
            <section className="mx-auto max-w-[770px]">
              <div
                role="button"
                tabIndex={isLoading ? -1 : 0}
                aria-label={t("bulk.dropzoneLabel")}
                onClick={() => { if (!isLoading) fileInputRef.current?.click(); }}
                onKeyDown={(event) => {
                  if (!isLoading && (event.key === "Enter" || event.key === " ")) {
                    event.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                onDragEnter={(event) => { event.preventDefault(); setIsDragging(true); }}
                onDragOver={(event) => event.preventDefault()}
                onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setIsDragging(false); }}
                onDrop={(event) => { event.preventDefault(); setIsDragging(false); const file = event.dataTransfer.files[0]; if (file && !isLoading) void handleFile(file); }}
                className={`flex min-h-[250px] cursor-pointer flex-col items-center justify-center rounded-[8px] border-2 border-dashed bg-surface px-5 py-8 text-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${isDragging ? "border-brand bg-brand-soft" : "border-line hover:border-brand-line"} ${isLoading ? "cursor-wait" : ""}`}
              >
                <span className="mb-4 grid h-14 w-14 place-items-center rounded-[12px] bg-brand-soft text-brand">
                  {isLoading ? <Loader2 className="h-7 w-7 animate-spin" /> : <CloudUpload className="h-7 w-7" strokeWidth={1.8} />}
                </span>
                <span className="text-base font-bold text-heading">{t("bulk.dropHere")}</span>
                <span className="mt-1 text-sm text-muted">{t("bulk.orChoose")}</span>
                <span className="mt-4 inline-flex h-10 items-center gap-2 rounded-[6px] bg-[#0c7658] px-4 text-sm font-bold text-white"><FileText className="h-4 w-4" />{t("bulk.chooseFile")}</span>
                <span className="mt-3 text-xs text-faint">{t("bulk.supported")}</span>
              </div>
              {status && <p className="mt-3 text-center text-sm text-muted" role="status">{render(status)}</p>}
      <label className="mt-4 flex w-fit items-center gap-2 text-sm font-semibold text-ink-2">
                <input type="checkbox" checked={inStockOnly} onChange={(event) => setInStockOnly(event.target.checked)} className="h-4 w-4 accent-brand" />
                {t("bulk.inStockOnly")}
      </label>
              <fieldset className="mt-3 flex flex-wrap items-center gap-3 text-sm font-semibold text-ink-2">
                <legend className="sr-only">{t("bulk.limitTypes")}</legend>
                {([["equipment", t("bulk.typeEquipment")], ["other", t("bulk.typeOther")], ["spare", t("bulk.typeSpare")]] as const).map(([type, label]) => (
                  <label key={type} className="flex items-center gap-1.5">
                    <input type="checkbox" checked={productTypes.includes(type)} onChange={(event) => setProductTypes((current) => event.target.checked ? [...current, type] : current.filter((entry) => entry !== type))} className="h-4 w-4 accent-brand" />
                    {label}
                  </label>
                ))}
              </fieldset>
              {sheets.length > 1 && (
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <label htmlFor="sheet-select" className="text-sm font-bold">{t("bulk.sheet")}</label>
                  <select id="sheet-select" value={selectedSheetId} disabled={isLoading} onChange={(event) => { const sheet = sheets.find((item) => item.id === event.target.value); setSelectedSheetId(event.target.value); if (sheet) setSelectedSheetName(sheet.name); }} className="h-10 min-w-56 rounded-[6px] border border-line bg-surface px-3 text-sm font-semibold">
                    {sheets.map((sheet) => <option key={sheet.id} value={sheet.id}>{t("bulk.sheetOption", { name: sheet.name, count: sheet.rows.length })}</option>)}
                  </select>
                  <button type="button" disabled={isLoading || !selectedSheetId} onClick={() => { const sheet = sheets.find((item) => item.id === selectedSheetId); if (sheet) void matchRows(sheet.rows, sheet.name, existingTemplateMatchCount(sheet), sheet.template === "supplier-quotation"); }} className="inline-flex h-10 items-center gap-2 rounded-[6px] bg-[#0c7255] px-4 text-sm font-bold text-white disabled:opacity-50">
                    {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}{t("bulk.startMatching")}
                  </button>
                </div>
              )}
            </section>
          )}

          {rows.length > 0 && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
                <div className="min-w-0">
                  <div className="font-bold text-ink">{fileName} {selectedSheetName ? `· ${selectedSheetName}` : ""}</div>
                  <div className="mt-1 text-xs text-muted">{t("bulk.itemCount", { count: rows.length })} · {render(status)}</div>
                </div>
                <button type="button" onClick={() => fileInputRef.current?.click()} className="h-9 rounded-[6px] border border-line-strong bg-surface px-3 text-sm font-bold text-ink-2">{t("bulk.changeFile")}</button>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {([
                  ["all", t("bulk.filterAll"), rows.length, "text-ink"],
                  ["review", t("bulk.filterReview"), reviewCount, "text-warning"],
                  ["selected", t("bulk.filterSelected"), selectedCount, "text-success"],
                  ["skipped", t("bulk.filterSkipped"), skippedCount, "text-muted"],
                ] as const).map(([filter, label, count, color]) => (
                  <button key={filter} type="button" onClick={() => changeRowFilter(filter)} className={`flex items-center justify-between rounded-[6px] border px-3 py-2 text-left ${rowFilter === filter ? "border-brand bg-brand-soft" : "border-line bg-surface"}`}>
                    <span className="text-xs font-semibold text-muted">{label}</span><span className={`text-lg font-extrabold ${color}`}>{count}</span>
                  </button>
                ))}
              </div>

              <div className="overflow-hidden rounded-[8px] border border-line-strong bg-surface">
                <div className="flex items-center justify-between gap-3 border-b border-line-strong px-3 py-3 sm:px-4">
                  <div className="font-extrabold text-ink">{t("bulk.reviewTitle")}</div>
                  <div className="flex items-center gap-2">
                    <div className="flex items-center gap-1.5 text-xs text-muted"><Filter className="h-3.5 w-3.5" />{t("bulk.rowCount", { count: filteredRows.length })}</div>
                    {rowFilter === "skipped" ? (
                      <button type="button" onClick={restoreAllSkipped} disabled={skippedCount === 0} className="rounded-[6px] border border-brand-line bg-brand-soft px-3 py-1.5 text-[11px] font-bold text-success hover:bg-brand-soft-2 disabled:cursor-not-allowed disabled:opacity-45">
                        {t("bulk.restoreAll", { count: skippedCount })}
                      </button>
                    ) : (
                      <div className="flex items-center gap-2">
                        {skippedCount > 0 && <button type="button" onClick={() => changeRowFilter("skipped")} className="rounded-[6px] border border-line-strong bg-surface px-3 py-1.5 text-[11px] font-bold text-ink-2 hover:bg-surface-soft">{t("bulk.reviewSkipped", { count: skippedCount })}</button>}
                        <button type="button" onClick={skipAllPending} disabled={reviewCount === 0} className="rounded-[6px] border border-danger-line bg-surface px-3 py-1.5 text-[11px] font-bold text-danger hover:bg-danger-soft disabled:cursor-not-allowed disabled:opacity-45">
                          {t("bulk.skipAllPending", { count: reviewCount })}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[1480px] table-fixed border-collapse text-xs text-ink">
                    <colgroup>
                      <col className="w-12" /><col className="w-56" />
                      <col className="w-auto" /><col className="w-40" /><col className="w-64" />
                    </colgroup>
                    <thead className="bg-surface-muted">
                      <tr>{[t("bulk.colNo"), t("bulk.colCustomerItem"), t("bulk.colMatched"), t("bulk.colReferenceImage"), t("bulk.colMatchedImage")].map((label) => <th key={label} className="border border-line-strong px-2 py-2 text-center font-bold">{label}</th>)}</tr>
                    </thead>
                    <tbody>
                      {filteredRows.map((row, index) => {
                        const product = selectedProduct(row);
                        return (
                          <tr key={row.id} className={`h-28 align-middle odd:bg-surface even:bg-surface-soft ${activeCatalogRowId === row.id ? "sticky top-0 z-40 shadow-[0_8px_18px_rgba(19,35,30,0.16)]" : ""}`}>
                            <td className="border border-line-strong bg-peach px-2 text-center font-semibold">{row.id || index + 1}</td>
                          <td className="border border-line-strong px-3 py-2 font-semibold">
                            <div>{row.sourceName}</div>
                            {row.sku && <div className="mt-1 text-[10px] text-muted">{t("bulk.sku", { sku: row.sku })}</div>}
                            {row.specQuery && <div className="mt-1 text-[10px] font-normal text-muted">{row.specQuery}</div>}
                            <div className="mt-1 text-[10px] text-muted">{t("bulk.qty", { count: row.quantity })}</div>
                          </td>
                            <td className="border border-line-strong px-2 py-2">
                              <div className="space-y-2">
                                <div className="flex gap-1">
                                  <input
                                    type="search"
                                    ref={(element) => { catalogInputRefs.current[row.id] = element; }}
                                    value={catalogQueries[row.id] ?? row.sourceName}
                                    disabled={row.skipped}
                                    onFocus={() => { setActiveCatalogRowId(row.id); positionCatalogDropdown(row.id); }}
                                    onChange={(event) => updateCatalogQuery(row.id, event.target.value)}
                                    onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); if (catalogTimersRef.current[row.id]) clearTimeout(catalogTimersRef.current[row.id]); void searchCatalog(row.id); } }}
                                    placeholder={t("bulk.catalogPlaceholder")}
                                    aria-label={t("bulk.catalogAria", { name: row.sourceName })}
                                    className="h-9 min-w-0 flex-1 rounded-[6px] border border-line-strong bg-surface px-2 text-xs disabled:bg-surface-muted"
                                  />
                                  <button type="button" onClick={() => void searchCatalog(row.id)} disabled={row.skipped || catalogSearching[row.id] || !catalogQueries[row.id]?.trim()} aria-label={t("bulk.searchButton")} title={t("bulk.searchWholeCatalog")} className="grid h-9 w-9 shrink-0 place-items-center rounded-[6px] bg-[#0c7255] text-white disabled:opacity-45">
                                    {catalogSearching[row.id] ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                                  </button>
                                </div>
                                {catalogErrors[row.id] && <div className="text-[11px] text-danger">{catalogErrors[row.id]}</div>}
                                {catalogResults[row.id]?.length === 0 && catalogQueries[row.id]?.trim().length >= 2 && !catalogSearching[row.id] && !catalogErrors[row.id] && <div className="text-[11px] text-muted">{t("bulk.noCatalogResults")}</div>}
                                {catalogQueries[row.id]?.trim().length === 1 && <div className="text-[11px] text-muted">{t("bulk.typeOneMore")}</div>}
                                {row.matches.length ? (
                                <div className="space-y-2">
                                  <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wide text-muted">
                                    <span>{t("bulk.suggested", { count: row.matches.length })}</span>
                                    {row.selectedGoodId && <button type="button" onClick={() => updateSelection(row.id, null)} className="font-semibold underline">{t("bulk.clearSelection")}</button>}
                                  </div>
                                  {row.matches.slice(0, 3).map((match, matchIndex) => {
                                    const rank = row.matchScores?.find((entry) => entry.goodId === match.goodId);
                                    const isSelected = row.selectedGoodId === match.goodId;
                                    const copyDetails = `${match.goodCode}\n${match.title || match.goodName}\n${match.brand} | ${match.productType}\nPrice: ${money(match.price)} | Stock: ${match.totalStock}`;
                                    return (
                                      <div key={match.goodId} className={`grid w-full grid-cols-[96px_minmax(0,1fr)_auto] items-center gap-2 rounded-[7px] border p-2 text-left transition-colors ${isSelected ? "border-brand bg-brand-soft ring-1 ring-brand" : "border-line bg-surface"}`}>
                                        <span className="light-scope grid h-24 w-24 place-items-center overflow-hidden rounded border border-line bg-surface">
                                          {match.image ? <img src={match.image} alt="" className="h-full w-full object-contain" /> : <span className="text-[9px] text-faint">{t("product.noImageShort")}</span>}
                                        </span>
                                        <span className="min-w-0">
                                          <span className="flex flex-wrap items-center gap-1.5">
                                            <span className="text-[11px] font-extrabold text-brand">{match.goodCode}</span>
                                            <button type="button" onClick={() => void copyText(match.goodCode, `${match.goodId}-sku`)} title={t("product.copySku")} aria-label={t("bulk.copySkuOf", { sku: match.goodCode })} className="rounded p-1 text-muted hover:bg-surface-muted hover:text-brand">
                                              {copiedKey === `${match.goodId}-sku` ? <span className="text-[9px] font-bold text-success">{t("bulk.copied")}</span> : <Copy className="h-3.5 w-3.5" />}
                                            </button>
                                            {matchIndex === 0 && <span className="rounded bg-brand-soft-2 px-1 py-0.5 text-[9px] font-bold text-success">{t("bulk.topMatch")}</span>}
                                            {rank && <span className={`rounded px-1 py-0.5 text-[9px] font-bold ${rank.confidence === "high" ? "bg-brand-soft-2 text-success" : rank.confidence === "medium" ? "bg-warning-soft text-warning" : "bg-danger-soft text-danger"}`}>{rank.score}%</span>}
                                          </span>
                                          <span className="mt-0.5 flex items-start gap-1 text-[10px] leading-4 text-ink-2">
                                            <span className="line-clamp-2">{match.title || match.goodName}</span>
                                            <button type="button" onClick={() => void copyText(match.title || match.goodName, `${match.goodId}-name`)} title={t("bulk.copyName")} aria-label={t("bulk.copyName")} className="shrink-0 rounded p-1 text-muted hover:bg-surface-muted hover:text-brand">
                                              {copiedKey === `${match.goodId}-name` ? <span className="text-[9px] font-bold text-success">{t("bulk.copied")}</span> : <Copy className="h-3 w-3" />}
                                            </button>
                                          </span>
                                          <span className="mt-0.5 block truncate text-[9px] text-muted">{match.brand} ? {match.productType}</span>
                                          {rank?.conflictingSpecs.length ? <span className="mt-0.5 block text-[9px] font-semibold text-danger">{t("bulk.specMismatch", { specs: rank.conflictingSpecs.join(", ") })}</span> : null}
                                        </span>
                                        <span className="text-right">
                                          <span className="block whitespace-nowrap text-[10px] font-bold text-ink">{money(match.price)}</span>
                                          <span className="mt-1 block whitespace-nowrap text-[9px] text-muted">{t("bulk.stock", { count: match.totalStock })}</span>
                                          <button type="button" onClick={() => void copyText(copyDetails, `${match.goodId}-details`)} className="mt-1 block w-full whitespace-nowrap rounded border border-line-strong px-2 py-1 text-[9px] font-semibold text-ink-2 hover:bg-surface">
                                            {copiedKey === `${match.goodId}-details` ? t("bulk.copied") : t("bulk.copyDetails")}
                                          </button>
                                          <button type="button" disabled={row.skipped} onClick={() => updateSelection(row.id, isSelected ? null : match.goodId)} className={`mt-1 block w-full whitespace-nowrap rounded px-2 py-1 text-[9px] font-bold disabled:opacity-50 ${isSelected ? "bg-[#9b2c2c] text-white hover:bg-[#7f1d1d]" : "border border-line-strong bg-surface text-ink-2"}`}>
                                            {isSelected ? t("bulk.remove") : t("bulk.choose")}
                                          </button>
                                        </span>
                                      </div>
                                    );
                                  })}
                                  {row.matches.length > 3 && <div className="text-center text-[10px] text-muted">{t("bulk.moreMatches", { count: row.matches.length - 3 })}</div>}
                                  {product && <div className="line-clamp-2 text-[11px] text-muted">{product.brand} | {t("bulk.stock", { count: product.totalStock })}{(() => { const rank = row.matchScores?.find((entry) => entry.goodId === product.goodId); return rank ? ` | ${t("bulk.matchScore", { score: rank.score, level: t(rank.confidence === "high" ? "bulk.confidenceHigh" : rank.confidence === "medium" ? "bulk.confidenceMedium" : "bulk.confidenceLow") })}${rank.conflictingSpecs.length ? ` | ${t("bulk.specDiff", { specs: rank.conflictingSpecs.join(", ") })}` : ""}` : ""; })()}</div>}
                                  <button type="button" onClick={() => toggleSkip(row.id)} className="text-[11px] font-bold text-muted underline underline-offset-2">{row.skipped ? t("bulk.restoreRow") : t("bulk.skipRow")}</button>
                                </div>
                              ) : (
                                <div className="space-y-2"><span className="text-[11px] text-danger">{row.error ? t("bulk.rowSearchFailed") : t("bulk.noMatches")}</span><br /><button type="button" onClick={() => toggleSkip(row.id)} className="text-[11px] font-bold text-muted underline underline-offset-2">{row.skipped ? t("bulk.restoreRow") : t("bulk.skipRow")}</button></div>
                              )}
                              </div>
                            </td>
                            <td className="border border-line-strong p-2 text-center">
                              <div className="flex flex-col items-center gap-1.5">
                                {row.sourceImage ? (
                                  <>
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img src={row.sourceImage} alt={`Reference for ${row.sourceName}`} className="light-scope h-32 w-40 rounded border border-line bg-surface object-contain" />
                                    <div className="flex items-center gap-2">
                                      <label className="cursor-pointer text-[10px] font-semibold text-brand underline">{t("bulk.changeImage")}<input type="file" accept="image/*" className="sr-only" onChange={(event) => { setSourceImage(row.id, event.target.files?.[0]); event.target.value = ""; }} /></label>
                                      <button type="button" onClick={() => removeSourceImage(row.id)} className="text-[10px] font-semibold text-muted underline">{t("bulk.removeImage")}</button>
                                    </div>
                                  </>
                                ) : (
                                  <label className="inline-flex h-8 cursor-pointer items-center gap-1 rounded border border-line-strong bg-surface px-2 text-[11px] font-semibold text-ink-2 hover:bg-canvas">
                                    <CloudUpload className="h-3.5 w-3.5" /> {t("bulk.addImage")}
                                    <input type="file" accept="image/*" className="sr-only" onChange={(event) => { setSourceImage(row.id, event.target.files?.[0]); event.target.value = ""; }} />
                                  </label>
                                )}
                              </div>
                            </td>
                            <td className="border border-line-strong p-2 text-center">
                              {product?.image ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={product.image} alt={`Matched product ${product.goodCode}`} className="light-scope mx-auto h-60 w-60 rounded border border-line bg-surface object-contain" />
                              ) : (
                                <span className="text-[11px] text-faint">-</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                      {!filteredRows.length && <tr><td colSpan={5} className="px-4 py-10 text-center text-sm text-muted">{t("bulk.emptyFilter")}</td></tr>}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
                <div>
                  <div className="text-sm font-bold text-ink">{t("bulk.selectedTotal", { total: money(grandTotal) })}</div>
                  <div className="mt-1 text-xs text-muted">{t("bulk.summary", { selected: selectedCount, review: reviewCount, skipped: skippedCount })}</div>
                </div>
                <button type="button" onClick={() => setIsPreviewOpen(true)} disabled={reviewCount > 0 || !selectedRows.length} className="inline-flex h-10 items-center justify-center gap-2 rounded-[6px] bg-[#0c7255] px-4 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-45">
                  <Eye className="h-4 w-4" />{t("bulk.preview")}
                </button>
              </div>
            </section>
          )}
        </div>
      </main>

      {typeof document !== "undefined" && activeCatalogRowId && catalogDropdownRect && catalogResults[activeCatalogRowId]?.length > 0 && createPortal(
        <div
          ref={catalogDropdownRef}
          role="listbox"
          aria-label={t("bulk.searchResultsAria")}
          className="overflow-y-auto rounded-[8px] border border-line-strong bg-surface shadow-2xl"
          style={{
            position: "fixed",
            zIndex: 10000,
            left: catalogDropdownRect.left,
            top: catalogDropdownRect.top,
            width: catalogDropdownRect.width,
            maxHeight: catalogDropdownRect.maxHeight,
          }}
        >
          <div className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-surface/95 px-3 py-2 backdrop-blur">
            <span className="text-[11px] font-bold text-ink-2">
              {t("bulk.searchResults", { count: catalogResults[activeCatalogRowId].length })}
              {rows.find((row) => row.id === activeCatalogRowId)?.sourceImage && <span className="ml-2 font-normal text-muted">{t("bulk.visualHint")}</span>}
            </span>
            <button type="button" onClick={() => { setActiveCatalogRowId(null); setCatalogDropdownRect(null); }} className="inline-flex items-center gap-1 rounded border border-line-strong px-2 py-1 text-[10px] font-semibold text-ink-2 hover:bg-canvas">
              <X className="h-3 w-3" /> {t("bulk.close")}
            </button>
          </div>
          {catalogResults[activeCatalogRowId].map((candidate) => (
            <button
              key={candidate.goodId}
              type="button"
              role="option"
              aria-selected="false"
              onClick={() => chooseCatalogProduct(activeCatalogRowId, candidate)}
              className="grid w-full grid-cols-[112px_minmax(0,1fr)] items-center gap-3 border-b border-surface-muted px-3 py-3 text-left last:border-b-0 hover:bg-brand-soft"
            >
              <span className="light-scope grid h-24 w-28 place-items-center overflow-hidden rounded border border-line bg-surface">
                {candidate.image ? <img src={candidate.image} alt="" className="h-full w-full object-contain" /> : <span className="text-[10px] text-faint">{t("product.noImageShort")}</span>}
              </span>
              <span className="min-w-0">
                <span className="flex flex-wrap items-center gap-2 text-[12px] font-extrabold text-brand">
                  <span>{candidate.goodCode}</span>
                  {catalogImageScores[activeCatalogRowId]?.[candidate.goodId] !== undefined && <span className="rounded bg-brand-soft px-1.5 py-0.5 text-[10px] font-bold text-success">{t("bulk.imageScore", { score: catalogImageScores[activeCatalogRowId][candidate.goodId] })}</span>}
                </span>
                <span className="mt-1 block line-clamp-2 text-[11px] leading-4 text-ink-2">{candidate.title || candidate.goodName}</span>
                <span className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-muted"><span>{candidate.brand}</span><span>{t("bulk.stock", { count: candidate.totalStock })}</span><span className="font-bold text-ink">{money(candidate.price)}</span></span>
              </span>
            </button>
          ))}
        </div>,
        document.body
      )}

      {isPreviewOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/45 p-3 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="preview-title"
          onClick={(event) => {
            if (event.target === event.currentTarget) setIsPreviewOpen(false);
          }}
        >
          <section className="mx-auto flex h-full max-w-[1750px] flex-col overflow-hidden rounded-[8px] bg-surface shadow-2xl">
            <header className="flex items-center justify-between gap-4 border-b border-line-strong px-4 py-3 sm:px-5">
              <div className="min-w-0">
                <h2 id="preview-title" className="truncate text-base font-extrabold text-ink">
                  {t("bulk.previewTitle")}
                </h2>
                <p className="truncate text-xs font-semibold text-muted">
                  {fileName || "Bulk product match"}
                  {selectedSheetName ? ` | ${selectedSheetName}` : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsPreviewOpen(false)}
                aria-label={t("bulk.closePreview")}
                title={t("bulk.closePreview")}
                className="grid h-9 w-9 shrink-0 place-items-center rounded-[6px] border border-line text-muted hover:bg-canvas hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </header>

            <div className="flex-1 overflow-auto bg-surface-muted p-3 sm:p-5">
                <div className="light-scope mx-auto min-w-[1550px] max-w-[1750px] bg-surface shadow-sm">
                <div className="border border-black bg-[#f2f2f2] px-2 py-2 text-xs font-bold text-black">
                  {fileName || "Bulk product match"}
                  {selectedSheetName ? ` | ${selectedSheetName}` : ""}
                </div>
                <table className="w-full table-fixed border-collapse text-[11px] text-black">
                  <colgroup>
                    <col className="w-14" />
                    <col className="w-40" />
                    <col className="w-32" />
                    <col className="w-48" />
                    <col className="w-16" />
                    <col className="w-56" />
                    <col className="w-48" />
                    <col className="w-48" />
                    <col className="w-28" />
                    <col className="w-32" />
                  </colgroup>
                  <thead className="sticky top-0 z-10 bg-[#d9d9d9]">
                    <tr>
                      {["No.", "Description", "SKU", "Specification", "Qty", "Matched product / SKU", "Reference image", "Matched image", "Unit Price", "Total Price"].map(
                        (label) => (
                          <th key={label} className="border border-black px-2 py-2 text-center font-bold">
                            {label}
                          </th>
                        )
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, index) => {
                      const product = selectedProduct(row);
                      return (
                        <tr key={row.id} className="h-24 align-middle">
                          <td className="border border-black bg-peach px-2 text-center">{index + 1}</td>
                          <td className="border border-black px-2 py-2 font-semibold">{row.sourceName}</td>
                          <td className="border border-black px-2 py-2">{row.sku || product?.goodCode || "-"}</td>
                          <td className="border border-black px-2 py-2">{row.specQuery || "-"}</td>
                          <td className="border border-black px-2 text-center">{row.quantity}</td>
                          <td className="border border-black px-2 py-2">
                            {product && (
                              <>
                                <div className="font-bold">{product.goodCode}</div>
                                <div className="mt-1">{product.title || product.goodName}</div>
                              </>
                            )}
                          </td>
                          <td className="border border-black p-2 text-center">
                            {row.sourceImage && (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={row.sourceImage} alt={`Reference for ${row.sourceName}`} className="mx-auto h-32 w-40 object-contain" />
                            )}
                          </td>
                          <td className="border border-black p-2 text-center">
                            {product?.image && (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={product.image} alt={`Matched product ${product.goodCode}`} className="mx-auto h-32 w-40 object-contain" />
                            )}
                          </td>
                          <td className="border border-black px-2 text-right">
                            {product ? money(product.price) : ""}
                          </td>
                          <td className="border border-black px-2 text-right font-bold">
                            {product ? money(row.quantity * product.price) : ""}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="bg-[#e2f0d9] font-extrabold">
                      <td colSpan={10} className="border border-black px-3 py-3 text-right">
                        Grand Total
                      </td>
                      <td className="border border-black px-2 text-right">{money(grandTotal)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line-strong px-4 py-3 sm:px-5">
              <div className="text-xs font-semibold text-muted">
                {t("bulk.previewSummary", { selected: selectedRows.length, blank: rows.length - selectedRows.length, total: money(grandTotal) })}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={exportPdf}
                  disabled={!selectedRows.length}
                  className="inline-flex h-10 items-center gap-2 rounded-[6px] border border-line-strong bg-surface px-4 text-sm font-bold text-ink disabled:opacity-50"
                >
                  <Download className="h-4 w-4" />
                  PDF
                </button>
                <button
                  type="button"
                  onClick={() => void exportExcel()}
                  disabled={!rows.length || isExporting}
                  className="inline-flex h-10 items-center gap-2 rounded-[6px] bg-[#0c7255] px-4 text-sm font-bold text-white disabled:opacity-50"
                >
                  {isExporting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                  {isExporting ? t("bulk.buildingExcel") : "Excel"}
                </button>
              </div>
            </footer>
          </section>
        </div>
      )}
    </div>
  );
}
