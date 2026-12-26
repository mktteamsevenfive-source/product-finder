# Sevenfive Product Finder

เว็บค้นหาสินค้าจาก Supabase ด้วย Next.js App Router, React และ TypeScript ข้อมูลสินค้า sync มาจาก Winspeed ผ่าน Google Apps Script หรือ Python

## เริ่มต้น

ต้องมี Node.js รุ่นที่รองรับ Next.js 16 และ npm

```bash
npm ci
```

คัดลอก `.env.example` เป็น `.env.local` แล้วตั้งค่า `NEXT_PUBLIC_SUPABASE_URL` และ `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` สำหรับหน้าเว็บ/API ค้นหา ค่า `SUPABASE_KEY` เป็น service-role secret สำหรับสคริปต์ sync เท่านั้น ห้ามตั้งชื่อนี้เป็น `NEXT_PUBLIC_*` หรือ commit ค่า secret จริง

```bash
npm run dev
npm run build
npm run lint
npm test
```

## Supabase

รัน `create_full_table.sql` ใน Supabase SQL Editor ก่อนเริ่ม sync เพื่อสร้าง/ปรับ schema, sync metadata และสิทธิ์ RLS ผู้ใช้ `anon` และ `authenticated` อ่านสินค้าได้ แต่ไม่มีสิทธิ์ insert/update/delete ผ่าน client; งานเขียนต้องใช้ service-role key ในระบบ sync ฝั่ง server ที่เชื่อถือได้

หากเคยรัน SQL เวอร์ชันเดิม ให้รันสคริปต์นี้อีกครั้งเพื่อถอน policy เขียนแบบเปิดกว้างที่มีชื่อเดิม สคริปต์จะไม่แก้ policy ชื่ออื่นที่สร้างเอง ควรตรวจหน้า Supabase Policies และ Database Grants เพิ่มเติมก่อน deploy

## Sync ข้อมูล

### Google Apps Script

คัดลอก `gas_sync_to_supabase.js` ไปยัง Apps Script ที่เข้าถึง spreadsheet แล้วตั้งค่าใน **Project Settings → Script Properties**:

- `SUPABASE_SERVICE_ROLE_KEY`: service-role secret จาก Supabase
- `PRUNE_STALE_PRODUCTS`: ตั้งเป็น `true` เฉพาะเมื่อ spreadsheet นี้เป็นแหล่งข้อมูลครบถ้วนและไม่มี sync Winspeed อื่นทำงานพร้อมกัน ค่าเริ่มต้นให้เว้นว่าง/ปิดไว้

เพิ่ม time-driven trigger ให้ `syncWinspeedToSupabaseDaily` ตามรอบที่ต้องการ สคริปต์ retry แต่ละ batch สูงสุด 3 ครั้งและหยุดเมื่อ batch ใดล้มเหลว โดยจะไม่เริ่ม cleanup ในกรณีนั้น

### Python CSV sync

ติดตั้ง dependency ของสคริปต์ตาม environment ที่ใช้งาน แล้วตั้ง `SUPABASE_URL` และ `SUPABASE_KEY` (service-role secret) ใน `.env` วาง `winspeed_data.csv` ไว้ใน working directory แล้วรัน:

```bash
python sync_winspeed_data.py
```

ตั้ง `PRUNE_STALE_PRODUCTS=true` เพื่อเปิดการลบเฉพาะแถวที่ `sync_source` เป็น `winspeed_data` ซึ่งไม่อยู่ในรอบ sync ล่าสุด ต้องแน่ใจว่า CSV เป็น snapshot ที่ครบจริง ไม่มีงาน sync แหล่งเดียวกันทำงานพร้อมกัน และทุก batch สำเร็จก่อนเปิดใช้ สคริปต์จะปฏิเสธชุดข้อมูลว่าง

`sync_to_supabase.py` เป็นตัวนำเข้ารูปแบบ CSV แบบ legacy และไม่ลบแถวเก่า หาก batch ล้มเหลวจะคืนสถานะ error แทนรายงานว่าสำเร็จ

## โครงสร้างสำคัญ

- `src/app/page.tsx`: state, URL filters, cache และ UI หลัก
- `src/app/api/search/route.ts`: query Supabase, paginate candidates และกรอง/จัดอันดับผลค้นหา
- `src/lib/search-parser.ts`: parse คำค้นและสเปก รวมถึง matching ประเภทสินค้า
- `src/components/`: header, search controls, product cards/table และ modal
- `create_full_table.sql`: schema/index/RLS สำหรับ catalog ปัจจุบัน
- `gas_sync_to_supabase.js`, `sync_winspeed_data.py`: full Winspeed sync

## หมายเหตุ

`npm test` รัน Node test runner ผ่าน `tsx`; ปัจจุบันครอบคลุม matching ของ product type ยังไม่มี database/API integration tests