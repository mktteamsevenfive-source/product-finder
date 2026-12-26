import os
import csv
import io
import requests
from supabase import create_client, Client
from dotenv import load_dotenv

# โหลดตัวแปรจาก .env
load_dotenv()

# ข้อมูลการเชื่อมต่อ Supabase
# Project Ref: bvvpteoohksaefghuvfa
SUPABASE_URL = os.getenv("SUPABASE_URL", "https://bvvpteoohksaefghuvfa.supabase.co")
SUPABASE_KEY = os.getenv("SUPABASE_KEY", "") # แนะนำให้ใช้ service_role key เพื่อ bypass RLS สำหรับการ sync

# Google Sheet Export CSV URL
SHEET_CSV_URL = "https://docs.google.com/spreadsheets/d/1_6qNOVtiWlxLBb7XbXz6A8OKPxSl00cpGu2dLVmp-rU/export?format=csv&gid=820916877"

def fetch_data():
    print(f"กำลังดาวน์โหลดข้อมูลล่าสุดจาก Google Sheets...")
    response = requests.get(SHEET_CSV_URL)
    response.encoding = 'utf-8'
    if response.status_code != 200:
        raise Exception(f"ไม่สามารถดาวน์โหลด Google Sheets ได้: Status {response.status_code}")
    
    reader = csv.DictReader(io.StringIO(response.text))
    records = []
    for row in reader:
        good_id = row.get("GoodID", "").strip()
        if not good_id:
            continue
        try:
            good_id_int = int(good_id)
        except ValueError:
            continue

        records.append({
            "good_id": good_id_int,
            "title": row.get("Title", "").strip() or None,
            "features_and_specifications": row.get("Features and Specifications", "").strip() or None,
            "main_category": row.get("Main Category", "").strip() or None,
            "sub_category": row.get("Sub Category", "").strip() or None,
        })
    print(f"อ่านข้อมูลสำเร็จ ทั้งหมด {len(records)} รายการ")
    return records

def sync_via_postgres(records, database_url, batch_size=1000):
    import psycopg
    from psycopg.rows import dict_row

    print(f"กำลังเชื่อมต่อ PostgreSQL Direct/Pooler...")
    total = len(records)
    with psycopg.connect(database_url) as conn:
        with conn.cursor() as cur:
            # สร้างตารางอัตโนมัติหากยังไม่มี
            cur.execute("""
                CREATE TABLE IF NOT EXISTS products (
                    good_id BIGINT PRIMARY KEY,
                    good_code TEXT,
                    good_name TEXT,
                    price NUMERIC DEFAULT 0,
                    brand TEXT,
                    product_type TEXT,
                    power_type TEXT,
                    category1 TEXT,
                    category2 TEXT,
                    total_stock NUMERIC DEFAULT 0,
                    incoming NUMERIC DEFAULT 0,
                    url TEXT,
                    image TEXT,
                    title TEXT,
                    features TEXT,
                    features_and_specifications TEXT,
                    main_category TEXT,
                    sub_category TEXT,
                    stock_ni NUMERIC DEFAULT 0,
                    stock_sh NUMERIC DEFAULT 0,
                    stock_pk NUMERIC DEFAULT 0,
                    stock_sm NUMERIC DEFAULT 0,
                    stock_04 NUMERIC DEFAULT 0,
                    now TEXT,
                    search_text TEXT,
                    search_text_thai TEXT,
                    updated_at TIMESTAMPTZ DEFAULT NOW()
                );
                CREATE INDEX IF NOT EXISTS idx_products_main_cat ON products(main_category);
                CREATE INDEX IF NOT EXISTS idx_products_sub_cat ON products(sub_category);
            """)
            conn.commit()

            print(f"กำลังเริ่ม Sync เข้า PostgreSQL (ทั้งหมด {total} รายการ)...")
            upsert_sql = """
                INSERT INTO products (good_id, title, features_and_specifications, main_category, sub_category, updated_at)
                VALUES (%s, %s, %s, %s, %s, NOW())
                ON CONFLICT (good_id) DO UPDATE SET
                    title = EXCLUDED.title,
                    features_and_specifications = EXCLUDED.features_and_specifications,
                    main_category = EXCLUDED.main_category,
                    sub_category = EXCLUDED.sub_category,
                    updated_at = NOW();
            """
            for i in range(0, total, batch_size):
                batch = records[i:i + batch_size]
                params = [
                    (
                        r["good_id"],
                        r["title"],
                        r["features_and_specifications"],
                        r["main_category"],
                        r["sub_category"]
                    )
                    for r in batch
                ]
                cur.executemany(upsert_sql, params)
                conn.commit()
                print(f"Sync สำเร็จ: {min(i + batch_size, total)}/{total}")
    print("Sync เข้า PostgreSQL เสร็จสิ้นเรียบร้อยแล้ว!")

def sync_via_api(records, batch_size=500):
    if not records:
        raise ValueError("ไม่มีข้อมูลสินค้า; ยกเลิก sync")
    if not SUPABASE_KEY:
        raise RuntimeError("กรุณาระบุ SUPABASE_KEY (service-role key) ในไฟล์ .env")

    supabase: Client = create_client(SUPABASE_URL, SUPABASE_KEY)
    total = len(records)
    print(f"กำลังเริ่ม Sync ข้อมูล {total} รายการเข้า Supabase API (Batch ละ {batch_size} รายการ)...")

    for i in range(0, total, batch_size):
        batch = records[i:i + batch_size]
        try:
            supabase.table("products").upsert(batch, on_conflict="good_id").execute()
            print(f"Sync สำเร็จ: {min(i + batch_size, total)}/{total}")
        except Exception as e:
            print(f"เกิดข้อผิดพลาดที่ batch {i} ถึง {i + batch_size}: {e}")
            raise RuntimeError(f"Sync ล้มเหลวที่ batch {i}; ข้อมูลอาจถูกอัปเดตเพียงบางส่วน") from e

    print("Sync ข้อมูลเสร็จสิ้นเรียบร้อยแล้ว!")

if __name__ == "__main__":
    records = fetch_data()
    db_url = os.getenv("DATABASE_URL", "")
    
    if db_url:
        sync_via_postgres(records, db_url)
    elif SUPABASE_KEY:
        sync_via_api(records)
    else:
        print("\n" + "="*50)
        print("ยังไม่ได้ระบุข้อมูลการเชื่อมต่อ Supabase ใน .env")
        print("เลือกใส่ค่าใดค่าหนึ่งใน .env ได้เลยครับ:")
        print("1. DATABASE_URL=postgresql://postgres:[PASSWORD]@db.bvvpteoohksaefghuvfa.supabase.co:5432/postgres")
        print("   (หรือใช้ Transaction pooler / Session pooler)")
        print("2. หรือ SUPABASE_KEY=service_role_key")
        print("="*50)

