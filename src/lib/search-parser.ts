import { Product, ProductTypeFilter, SpecSearchParams } from "./types";

export function clean(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

export function normalize(value: unknown): string {
  return String(value || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function tokenize(value: unknown): string[] {
  return normalize(value).split(/\s+/).map(clean).filter(Boolean);
}

export function parseProductQuery(query: string): { words: string[] } {
  const q = normalize(query);
  const stopWords = new Set([
    "product",
    "products",
    "equipment",
    "machine",
    "machines",
    "show",
    "find",
    "need",
    "want",
    "please",
    "all",
    "model",
    "models",
  ]);

  const words = tokenize(q).filter((word) => !stopWords.has(word));
  return { words };
}

export function parseSpecQuery(query: string): SpecSearchParams {
  const q = normalize(query);
  const result: SpecSearchParams = {
    powerType: "",
    wattage: null,
    voltage: null,
    capacityLitres: null,
    gnSize: "",
    tanks: null,
    baskets: null,
    words: [],
  };

  if (!q) return result;

  // POWER TYPE
  if (
    q.includes("gas") ||
    q.includes("lpg") ||
    q.includes("แก๊ส") ||
    q.includes("ก๊าซ")
  ) {
    result.powerType = "GAS";
  } else if (
    q.includes("electric") ||
    q.includes("electricity") ||
    q.includes("ไฟฟ้า") ||
    /\belec\b/.test(q)
  ) {
    result.powerType = "ELECTRICITY";
  }

  // WATTAGE
  const wattMatch = q.match(/(\d+(?:\.\d+)?)\s*(kw|kilowatt|kilowatts|w|watt|watts)\b/i);
  if (wattMatch) {
    let value = Number(wattMatch[1]);
    const unit = normalize(wattMatch[2]);
    if (unit === "kw" || unit === "kilowatt" || unit === "kilowatts") {
      value *= 1000;
    }
    result.wattage = value;
  }

  // VOLTAGE
  const voltageMatch = q.match(/(\d+(?:\.\d+)?)\s*(?:v|volt|volts)\b/i);
  if (voltageMatch) {
    result.voltage = Number(voltageMatch[1]);
  }

  // CAPACITY
  const capacityMatch = q.match(/(\d+(?:\.\d+)?)\s*(?:l|lt|lts|ltr|ltrs|liter|liters|litre|litres)\b/i);
  if (capacityMatch) {
    result.capacityLitres = Number(capacityMatch[1]);
  }

  // GN SIZE
  const gnMatch = q.match(/\b(?:gn\s*)?(\d+\s*\/\s*\d+)\b/i);
  if (gnMatch) {
    result.gnSize = gnMatch[1].replace(/\s+/g, "");
  }

  // TANKS
  const tankMatch = q.match(/\b(\d+)\s*[- ]?tanks?\b/i);
  if (tankMatch) {
    result.tanks = Number(tankMatch[1]);
  } else if (q.includes("single tank")) {
    result.tanks = 1;
  } else if (q.includes("double tank") || q.includes("dual tank")) {
    result.tanks = 2;
  }

  // BASKETS
  const basketMatch = q.match(/\b(\d+)\s*[- ]?baskets?\b/i);
  if (basketMatch) {
    result.baskets = Number(basketMatch[1]);
  } else if (q.includes("single basket")) {
    result.baskets = 1;
  } else if (q.includes("double basket") || q.includes("dual basket")) {
    result.baskets = 2;
  }

  // REMAINING WORDS
  let remaining = q;
  remaining = remaining.replace(/\d+(?:\.\d+)?\s*(?:kw|kilowatt|kilowatts|w|watt|watts)\b/gi, " ");
  remaining = remaining.replace(/\d+(?:\.\d+)?\s*(?:v|volt|volts)\b/gi, " ");
  remaining = remaining.replace(/\d+(?:\.\d+)?\s*(?:l|lt|lts|ltr|ltrs|liter|liters|litre|litres)\b/gi, " ");
  remaining = remaining.replace(/\b(?:gn\s*)?\d+\s*\/\s*\d+\b/gi, " ");
  remaining = remaining.replace(/\b\d+\s*[- ]?tanks?\b/gi, " ");
  remaining = remaining.replace(/\b(single|double|dual)\s+tank\b/gi, " ");
  remaining = remaining.replace(/\b\d+\s*[- ]?baskets?\b/gi, " ");
  remaining = remaining.replace(/\b(single|double|dual)\s+basket\b/gi, " ");
  remaining = remaining.replace(/\b(gas|lpg|electric|electricity|elec)\b/gi, " ");
  remaining = remaining.replace(/(แก๊ส|ก๊าซ|ไฟฟ้า)/g, " ");

  result.words = tokenize(remaining);
  return result;
}

export function evaluateWattage(text: string, requestedWatt: number): "exact" | "different" | "" {
  const t = normalize(text);
  const values: number[] = [];

  const wattRegex = /(\d+(?:\.\d+)?)\s*(?:w|watt|watts)\b/gi;
  let match;
  while ((match = wattRegex.exec(t)) !== null) {
    values.push(Number(match[1]));
  }

  const kwRegex = /(\d+(?:\.\d+)?)\s*(?:kw|kilowatt|kilowatts)\b/gi;
  while ((match = kwRegex.exec(t)) !== null) {
    values.push(Number(match[1]) * 1000);
  }

  if (values.includes(requestedWatt)) return "exact";
  if (values.length > 0) return "different";
  return "";
}

export function evaluateVoltage(text: string, requestedVoltage: number): "exact" | "different" | "" {
  const t = normalize(text);
  const values: number[] = [];

  const regex = /(\d+(?:\.\d+)?)\s*(?:v|volt|volts)\b/gi;
  let match;
  while ((match = regex.exec(t)) !== null) {
    values.push(Number(match[1]));
  }

  if (values.includes(requestedVoltage)) return "exact";
  if (values.length > 0) return "different";
  return "";
}

export function evaluateCapacity(text: string, requestedLitres: number): "exact" | "different" | "" {
  const t = normalize(text);
  const values: number[] = [];

  const regex = /(\d+(?:\.\d+)?)\s*(?:l|lt|lts|ltr|ltrs|liter|liters|litre|litres)\b/gi;
  let match;
  while ((match = regex.exec(t)) !== null) {
    values.push(Number(match[1]));
  }

  if (values.includes(requestedLitres)) return "exact";
  if (values.length > 0) return "different";
  return "";
}

export function evaluateGnSize(text: string, requestedSize: string): "exact" | "different" | "" {
  const t = normalize(text);
  const target = String(requestedSize || "").replace(/\s+/g, "");
  const sizes: string[] = [];

  const regex = /(?:\bgn\s*)?(\d+\s*\/\s*\d+)\b/gi;
  let match;
  while ((match = regex.exec(t)) !== null) {
    sizes.push(match[1].replace(/\s+/g, ""));
  }

  const unique = Array.from(new Set(sizes));
  if (unique.includes(target)) return "exact";
  if (unique.length > 0) return "different";
  return "";
}

export function getTankCountInfo(text: string): { found: boolean; counts: number[] } {
  const t = normalize(text);
  const counts: number[] = [];

  const regex = /\b(\d+)\s*[- ]?tanks?\b/gi;
  let match;
  while ((match = regex.exec(t)) !== null) {
    counts.push(Number(match[1]));
  }

  if (t.includes("single tank")) counts.push(1);
  if (t.includes("double tank") || t.includes("dual tank")) counts.push(2);

  const xRegex = /\b(\d+)\s*x\s*\d+(?:\.\d+)?\s*(?:l|lt|lts|ltr)\b/gi;
  while ((match = xRegex.exec(t)) !== null) {
    counts.push(Number(match[1]));
  }

  return {
    found: counts.length > 0,
    counts: Array.from(new Set(counts)),
  };
}

export function getBasketCountInfo(text: string): { found: boolean; counts: number[] } {
  const t = normalize(text);
  const counts: number[] = [];

  const regex = /\b(\d+)\s*[- ]?baskets?\b/gi;
  let match;
  while ((match = regex.exec(t)) !== null) {
    counts.push(Number(match[1]));
  }

  if (t.includes("single basket")) counts.push(1);
  if (t.includes("double basket") || t.includes("dual basket")) counts.push(2);

  return {
    found: counts.length > 0,
    counts: Array.from(new Set(counts)),
  };
}

export function allTermsMatch(text: string, words: string[]): boolean {
  if (!words || words.length === 0) return true;
  const t = normalize(text);
  for (const word of words) {
    if (!t.includes(normalize(word))) return false;
  }
  return true;
}

export function powerMatches(source: string, requested: string): boolean {
  const sourceText = normalize(source);
  const reqText = normalize(requested);

  if (reqText === "gas") {
    return sourceText.includes("gas") || sourceText.includes("lpg");
  }
  if (reqText === "electricity") {
    return sourceText.includes("electric");
  }
  return sourceText === reqText;
}

export function getStatus(name: string): string {
  const s = String(name || "");
  const statuses = [
    "ห้ามขายให้ขายรุ่นเก่าก่อน",
    "เลิกสั่ง",
    "เลิกผลิต",
    "ห้ามสั่ง",
    "ห้ามขาย",
  ];
  for (const status of statuses) {
    if (s.includes(status)) return status;
  }
  return "";
}

export function isProductTypeSelected(productType: string, selectedTypes: ProductTypeFilter[]): boolean {
  if (!selectedTypes || selectedTypes.length === 0) return false;
  const type = normalize(productType).replace(/_/g, " ");

  for (const selected of selectedTypes) {
    if (selected === "equipment" && type === "equipment") return true;
    if (selected === "spare" && type === "spare parts") return true;
    if (
      selected === "other" &&
      (type === "general product" ||
        type === "accessory" ||
        type === "ใช้ภายใน" ||
        type === "consumable")
    ) {
      return true;
    }
  }
  return false;
}

export function sortProducts(a: Product, b: Product): number {
  const stockA = Number(a.totalStock) || 0;
  const stockB = Number(b.totalStock) || 0;
  const incomingA = Number(a.incoming) || 0;
  const incomingB = Number(b.incoming) || 0;

  const totalA = stockA + incomingA;
  const totalB = stockB + incomingB;

  if (totalA !== totalB) {
    return totalB - totalA;
  }

  const skuA = String(a.goodCode || "").trim().toUpperCase();
  const skuB = String(b.goodCode || "").trim().toUpperCase();

  if (totalA === 0 && totalB === 0) {
    return skuA.localeCompare(skuB, "en", { numeric: true, sensitivity: "base" });
  }

  if (stockA !== stockB) {
    return stockB - stockA;
  }

  if (incomingA !== incomingB) {
    return incomingB - incomingA;
  }

  return skuA.localeCompare(skuB, "en", { numeric: true, sensitivity: "base" });
}

export function filterProduct(
  product: Product,
  productSearch: { words: string[] },
  specSearch: SpecSearchParams,
  selectedTypes: ProductTypeFilter[]
): boolean {
  // 1. Product Type Filter
  if (!isProductTypeSelected(product.productType, selectedTypes)) {
    return false;
  }

  // 2. Product Name Term Match
  const nameText = [
    product.goodCode,
    product.goodName,
    product.brand,
    product.category1,
    product.category2,
    product.title,
    product.mainCategory,
    product.subCategory,
    product.searchText,
    product.searchTextThai,
  ].join(" ");

  if (!allTermsMatch(nameText, productSearch.words)) {
    return false;
  }

  // 3. Power Type
  if (specSearch.powerType && !powerMatches(product.powerType, specSearch.powerType)) {
    return false;
  }

  const primarySpecText = [product.goodName, product.title].join(" ");

  // 4. Wattage
  if (specSearch.wattage !== null) {
    const primaryResult = evaluateWattage(primarySpecText, specSearch.wattage);
    if (primaryResult === "different") return false;
    if (primaryResult !== "exact") {
      const fallbackResult = evaluateWattage(product.features, specSearch.wattage);
      if (fallbackResult !== "exact") return false;
    }
  }

  // 5. Voltage
  if (specSearch.voltage !== null) {
    const primaryResult = evaluateVoltage(primarySpecText, specSearch.voltage);
    if (primaryResult === "different") return false;
    if (primaryResult !== "exact") {
      const fallbackResult = evaluateVoltage(product.features, specSearch.voltage);
      if (fallbackResult !== "exact") return false;
    }
  }

  // 6. Capacity
  if (specSearch.capacityLitres !== null) {
    const primaryResult = evaluateCapacity(primarySpecText, specSearch.capacityLitres);
    if (primaryResult === "different") return false;
    if (primaryResult !== "exact") {
      const fallbackResult = evaluateCapacity(product.features, specSearch.capacityLitres);
      if (fallbackResult !== "exact") return false;
    }
  }

  // 7. GN Size
  if (specSearch.gnSize) {
    const primaryResult = evaluateGnSize(primarySpecText, specSearch.gnSize);
    if (primaryResult === "different") return false;
    if (primaryResult !== "exact") {
      const fallbackResult = evaluateGnSize(product.features, specSearch.gnSize);
      if (fallbackResult !== "exact") return false;
    }
  }

  // 8. Tanks
  if (specSearch.tanks !== null) {
    const primaryInfo = getTankCountInfo(primarySpecText);
    if (primaryInfo.found) {
      if (!primaryInfo.counts.includes(specSearch.tanks)) return false;
    } else {
      const fallbackInfo = getTankCountInfo(product.features);
      if (!fallbackInfo.found || !fallbackInfo.counts.includes(specSearch.tanks)) return false;
    }
  }

  // 9. Baskets
  if (specSearch.baskets !== null) {
    const primaryInfo = getBasketCountInfo(primarySpecText);
    if (primaryInfo.found) {
      if (!primaryInfo.counts.includes(specSearch.baskets)) return false;
    } else {
      const fallbackInfo = getBasketCountInfo(product.features);
      if (!fallbackInfo.found || !fallbackInfo.counts.includes(specSearch.baskets)) return false;
    }
  }

  // 10. Remaining Spec Words
  if (specSearch.words.length > 0) {
    const fullSearchText = [
      product.goodName,
      product.title,
      product.features,
      product.searchText,
      product.searchTextThai,
    ].join(" ");
    if (!allTermsMatch(fullSearchText, specSearch.words)) {
      return false;
    }
  }

  return true;
}
