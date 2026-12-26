# แผนพัฒนาและเพิ่มประสิทธิภาพระบบค้นหาสินค้า (Search Optimization Roadmap)
**SevenFive Product Finder**

---

## 1. บทสรุปและเป้าหมาย (Executive Summary)

* **เป้าหมาย:** ลดระยะเวลาการค้นหาลงจากเดิม 500ms – 2,000ms ให้เหลือ **ต่ำกว่า 50ms** (หรือ 0 – 10ms ในกรณีแคช) เพื่อให้ผู้ใช้ค้นหาสินค้าได้รวดเร็วทันใจ (Instant Search)
* **สถานะปัจจุบัน:**
  * มีสินค้าและอะไหล่ในฐานข้อมูลระดับหมื่นรายการ
  * ระบบเดิมค้นหาด้วย `ilike '%คำ%'` บน 9 คอลัมน์พร้อมกัน ทำให้ PostgreSQL ต้องทำ Full Table Scan ทุกครั้ง
  * มีการดึงข้อมูลขนาดใหญ่ข้ามเน็ตเวิร์ก (Candidate 1,500 รายการ) เพื่อนำมาวนลูปกรองใน Serverless Function

```mermaid
graph LR
    User[ผู้ใช้งาน] -->|พิมพ์ค้นหา| Client[Frontend Web / Next.js]
    Client -->|API Request| Vercel[Vercel Serverless Function]
    Vercel -->|Query Candidate| Supabase[(Supabase PostgreSQL)]
    
    subgraph Bottlenecks [จุดที่ทำให้ช้าในปัจจุบัน]
        B1[1. Full Table Scan จาก ilike 9 คอลัมน์]
        B2[2. ข้อมูลขนาดใหญ่ข้าม Network 1,500 รายการ]
        B3[3. ไม่มี Edge / Client Cache สำหรับคำค้นหาซ้ำ]
    end
```

---

## 2. แผนการพัฒนาตามระยะ (Phased Roadmap)

### เฟสที่ 1: การปรับแต่งฐานข้อมูลและ API (เห็นผลทันที เร็วขึ้น 10-50 เท่า) ⚡⚡⚡
> **ระยะเวลาดำเนินการ:** 1 วัน  
> **ความเสี่ยง:** ต่ำ (ไม่กระทบโครงสร้างข้อมูลเดิม)

#### 1.1 สร้าง Trigram GIN Index บน Supabase
เปิดใช้งาน Extension `pg_trgm` และสร้าง Index แบบ Inverted Trigram บนคอลัมน์ `search_text` เพื่อให้การค้นหาแบบ Substring (`%keyword%`) วิ่งผ่าน Index ได้ทันที

**SQL Script:**
```sql
-- 1. เปิด Extension pg_trgm
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 2. สร้าง GIN Index สำหรับ search_text
CREATE INDEX IF NOT EXISTS idx_products_search_text_trgm 
ON products USING gin (search_text gin_trgm_ops);

-- 3. สร้าง Composite Index สำหรับ filter ประเภทสินค้าและสต็อก
CREATE INDEX IF NOT EXISTS idx_products_type_stock 
ON products (product_type, total_stock DESC);
```

#### 1.2 ปรับ Query ใน API Route (`src/app/api/search/route.ts`)
* **เปลี่ยนจากการ `.or()` 9 คอลัมน์:** ให้ค้นหาเจาะจงเฉพาะคอลัมน์ `search_text` ที่ได้รวมข้อมูลสำคัญไว้แล้วทั้งหมด
* **กรอง `product_type` ที่ระดับ Database:** ส่งค่าประเภทสินค้าเข้าไปในเงื่อนไข `.in('product_type', ...)` ใน SQL เพื่อตัดข้อมูลที่ไม่ตรงออกตั้งแต่ฐานข้อมูล
* **ดึงเฉพาะคอลัมน์ที่จำเป็น:** หลีกเลี่ยง `select('*')` โดยตัดคอลัมน์สเปกขนาดยาวที่ไม่จำเป็นในการแสดงผลการ์ดออก หรือลด candidate pool ลงเหลือ 300 - 500 รายการ

---

### เฟสที่ 2: ระบบแคชและปรับปรุงฝั่ง Client (เร็วระดับ 0 – 10ms) ⚡⚡
> **ระยะเวลาดำเนินการ:** 1 - 2 วัน  
> **ความเสี่ยง:** ต่ำมาก

#### 2.1 Vercel Edge Caching (HTTP Cache-Control)
สำหรับคำค้นหายอดนิยม (เช่น `sink`, `fryer`, `pan`, `oven`):
* กำหนด Header ให้ Vercel CDN แคชผลลัพธ์ไว้ที่ขอบเครือข่าย (Edge CDN)
```ts
return NextResponse.json(data, {
  headers: {
    'Cache-Control': 'public, s-maxage=120, stale-while-revalidate=600',
  },
});
```
* **ผลลัพธ์:** เมื่อมีผู้ค้นหาคำซ้ำ ระบบจะตอบกลับจาก CDN Edge ในเวลา **5 – 15ms** โดยไม่ต้องยิงไปฐานข้อมูล

#### 2.2 In-Memory Cache ฝั่งเบราว์เซอร์ (Client-side)
* เก็บผลลัพธ์คำค้นหาล่าสุด 30 คำไว้ในหน่วยความจำของหน้าเว็บ (LRU Cache หรือ Map)
* เมื่อผู้ใช้คลิกสลับฟิลเตอร์ หรือพิมพ์คำค้นหาเดิมซ้ำ แสดงผลได้ทันทีใน **0ms** (ไม่ต้องส่ง Request)

#### 2.3 Search Input Debounce (ลดการยิง Request ที่ไม่จำเป็น)
* เพิ่มหน่วงเวลา 250 - 300ms หากทำระบบค้นหาแบบ Real-time ตามที่พิมพ์ (Search-as-you-type)

---

### เฟสที่ 3: ระบบค้นหาขั้นสูงระดับองค์กร (Dedicated Search Engine) 🚀
> **พิจารณาทำเมื่อ:** สินค้ามีจำนวนมากกว่า 100,000 ชิ้น หรือต้องการฟังก์ชันค้นหาขั้นสูง

#### ตัวเลือกที่แนะนำ:
1. **Typesense / Meilisearch:**
   * ออกแบบมาสำหรับ Instant Search โดยเฉพาะ (ความเร็วในการค้นหาเฉลี่ย 2 – 5ms)
   * รองรับ **Typo Tolerance** (พิมพ์ผิดก็ค้นหาเจอ เช่น `freyr` -> `fryer`)
   * ทำระบบ Highlight คำค้นหาในข้อความอัตโนมัติ
2. **PostgreSQL Full-Text Search (tsvector + tsquery):**
   * ใช้ความสามารถในตัวของ Supabase โดยแปลงข้อความเป็น Lexeme (คำรากศัพท์)

---

## 3. ตารางเปรียบเทียบประสิทธิภาพก่อนและหลัง (Expected Performance)

| มิติการวัดผล | ก่อนการปรับแต่ง (Current) | หลังทำเฟสที่ 1 (DB + API) | หลังทำเฟสที่ 2 (Edge + Client Cache) |
| :--- | :---: | :---: | :---: |
| **Response Time (คำค้นหาใหม่)** | 500 – 2,000 ms | **30 – 80 ms** | **30 – 80 ms** |
| **Response Time (คำค้นหาซ้ำ)** | 500 – 2,000 ms | 30 – 80 ms | **0 – 15 ms** |
| **Database Load / CPU** | สูง (Full Table Scan ทุกครั้ง) | **ลดลง 80%** | **ลดลง 95%** |
| **Network Payload Size** | ~1.5 - 3 MB ต่อครั้ง | **~200 - 400 KB** | **0 KB (เมื่อติดแคช)** |

---

## 4. แผนงานการลงมือปฏิบัติ (Action Checklist)

- [x] **Step 1:** สร้างไฟล์สคริปต์ SQL [optimize_search_index.sql](file:///c:/Users/0125024/Documents/product-finder/optimize_search_index.sql) พร้อม Backfill ข้อมูล `search_text` ให้ครบ 100% (48,276 รายการ)
- [x] **Step 2:** แก้ไขไฟล์ `src/app/api/search/route.ts` ให้ query ผ่าน `search_text`, กรอง `product_type` ใน SQL, และเลือกเฉพาะคอลัมน์ที่จำเป็น
- [x] **Step 3:** เพิ่ม `Cache-Control` header (Edge CDN caching) ใน API Response
- [x] **Step 4:** เพิ่ม In-Memory Cache (0ms), Debounce 300ms, ฟิลเตอร์ In-Stock Only, และ URL Query Sync ใน `src/app/page.tsx`
- [x] **Step 5:** วัดผลความเร็วและทดสอบ End-to-End ผ่าน Browser Subagent เรียบร้อยแล้ว
