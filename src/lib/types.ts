export interface WarehouseLocation {
  stockCode: string; // e.g. "Stock NI"
  inveCode: string;
  locaCode: string;
  quantity: number;
  reserved: boolean;
}

export interface IncomingShipment {
  vesselName: string;
  shipmentName: string;
  containerClosedDate: string | null;
  departureDate: string | null;
  arrivalBangkokDate: string | null;
  officeArrivalDate: string | null;
}

export interface Product {
  goodId: number;
  goodCode: string; // SKU
  goodName: string; // Winspeed name
  goodMarketName?: string;
  category?: string; // Internal Winspeed category code, e.g. "NTS025"
  unitName?: string;
  locations?: WarehouseLocation[];
  shipments?: IncomingShipment[];
  price: number;
  brand: string;
  productType: string;
  powerType: string;
  category1: string;
  category2: string;
  totalStock: number;
  incoming: number;
  url: string;
  image: string;
  title: string;
  features: string;
  mainCategory: string;
  subCategory: string;
  stockNI: number;
  stockSH: number;
  stockPK: number;
  stockSM: number;
  stock04: number;
  now: string;
  searchText?: string;
  searchTextThai?: string;
  status?: string;
}

export type ProductTypeFilter = 'equipment' | 'other' | 'spare';

export interface SearchFilters {
  productQuery: string;
  specQuery: string;
  productTypes: ProductTypeFilter[];
  inStockOnly?: boolean;
  brand?: string;
}

export interface SpecSearchParams {
  powerType: string;
  wattage: number | null;
  voltage: number | null;
  capacityLitres: number | null;
  gnSize: string;
  tanks: number | null;
  baskets: number | null;
  words: string[];
}

export interface SearchResult {
  count: number;
  totalCount?: number;
  availableBrands?: string[];
  availableMainCategories?: string[];
  availableSubCategories?: string[];
  subCategoriesByMainCategory?: Record<string, string[]>;
  products: Product[];
  message?: string;
  executionTimeMs?: number;
  cached?: boolean;
}
