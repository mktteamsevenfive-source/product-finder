-- ==============================================================================
-- สคริปต์เพิ่มประสิทธิภาพฐานข้อมูลสำหรับการค้นหาสินค้า (SevenFive Product Finder)
-- คัดลอกสคริปต์นี้ไปรันใน Supabase Dashboard -> SQL Editor
-- ==============================================================================

-- 1. เปิด Extension pg_trgm สำหรับ Inverted Trigram Indexing (ค้นหาคำเร็วระดับ 0 - 30ms)
CREATE EXTENSION IF NOT EXISTS pg_trgm;

ALTER TABLE products ADD COLUMN IF NOT EXISTS search_text_thai text;

-- 2. สร้าง GIN Index บนคอลัมน์ search_text (รองรับคำค้นหาย่อย %keyword% บน 48,000+ รายการ)
CREATE INDEX IF NOT EXISTS idx_products_search_text_trgm 
ON products USING gin (search_text gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_products_search_text_thai_trgm
ON products USING gin (search_text_thai gin_trgm_ops);

-- 3. สร้าง Composite Index สำหรับกรอง product_type ควบคู่กับการเรียงลำดับสต็อก
CREATE INDEX IF NOT EXISTS idx_products_type_stock 
ON products (product_type, total_stock DESC);

-- 4. สร้าง Composite Index สำหรับกรอง brand ควบคู่กับสต็อก
CREATE INDEX IF NOT EXISTS idx_products_brand_stock 
ON products (brand, total_stock DESC);

-- 5. สร้าง Index สำหรับการค้นหาด้วย good_code (SKU) แบบตรงเป๊ะ
CREATE INDEX IF NOT EXISTS idx_products_good_code_exact
ON products (good_code);

-- 6. ตรวจสอบสถานะ Index ที่สร้างเรียบร้อยแล้ว
SELECT 
    indexname, 
    indexdef 
FROM pg_indexes 
WHERE tablename = 'products' 
  AND indexname LIKE 'idx_products_%';
