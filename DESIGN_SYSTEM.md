# Sevenfive Product Finder Design System

แนวทางภาพและคอมโพเนนต์ของเว็บค้นหาสินค้า Next.js ปัจจุบัน ค่า CSS tokens หลักอยู่ใน `src/app/globals.css`; หน้าตัวอย่างใช้งานอยู่ที่ `src/app/design-guide/page.tsx`.

## Visual foundation

- ใช้สีเขียว Sevenfive เป็นสีหลัก, brass gold เป็น accent และพื้นผิวสีขาว/เขียวอ่อนเพื่อแยกเนื้อหา
- ตัวแปรสีและสถานะที่ใช้จริง: `--brand`, `--brand-strong`, `--brand-dark`, `--brand-soft`, `--accent`, `--success`, `--danger`, `--warning` และ `--border`
- ฟอนต์หลักคือ Plus Jakarta Sans พร้อม Noto Sans Thai และ system fallback
- ใช้ radius tokens `--radius-xl`, `--radius-lg`, `--radius-md`, `--radius-sm` และ shadow tokens ที่กำหนดใน global CSS

## Product finder components

- `Header`: brand mark และส่วนหัวของแอป
- `SearchPanel`: คำค้นสินค้า/สเปก, product type, stock-only, brand, ส่วนลด, sort และสลับ grid/table
- `ProductCard` และ `ProductTable`: แสดง SKU, ชื่อ, ราคา, สต็อก/สินค้าเข้า, สถานะ และข้อมูลสินค้า
- `ProductModal`: รายละเอียดสินค้าและการคำนวณส่วนลด
- `src/app/page.tsx`: ประกอบ workflow ค้นหา จัดการ URL/cache และเลือกมุมมองผลลัพธ์

## Interaction and status

- สถานะ stock, incoming, warning และ error ใช้ semantic color tokens ไม่สื่อความหมายด้วยสีอย่างเดียว
- ปุ่มส่วนลดและ product-type chips แสดง selected state ให้ชัดเจน
- คำค้นหลัก debounce 300 ms; แบรนด์และ stock filter เรียกค้นหาเมื่อเปลี่ยนค่า
- รองรับทั้ง grid และ table และเปิดรายละเอียดผ่าน product modal

## Source of truth

เมื่อเอกสารนี้ไม่ตรงกับ UI ให้ยึด `src/app/globals.css` และคอมโพเนนต์ใน `src/components/` เป็นพฤติกรรมจริง อัปเดตหน้านี้พร้อมกันเมื่อเพิ่ม/เปลี่ยน token หรือ interaction สำคัญ