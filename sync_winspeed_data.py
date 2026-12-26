import os
import csv
import io
import uuid
import requests
from supabase import create_client, Client
from dotenv import load_dotenv

load_dotenv()

SUPABASE_URL = os.getenv("SUPABASE_URL", "https://bvvpteoohksaefghuvfa.supabase.co")
SUPABASE_KEY = os.getenv("SUPABASE_KEY", "")

WINSPEED_CSV_PATH = "winspeed_data.csv"

def clean_num(val, default=0.0):
    if not val:
        return default
    try:
        val_str = str(val).replace(",", "").strip()
        return float(val_str)
    except (ValueError, TypeError):
        return default

def normalize(val):
    if not val:
        return ""
    return str(val).strip().lower()

def build_search_text(row):
    # เลียนแบบ buildSearchText จาก buildsearchindex.gs:
    # GoodCode + GoodName1 + Brand + ProductType + PowerType + Category1 + Category2 + title + Features + MainCategory + SubCategory
    parts = [
        row.get("good_code", ""),
        row.get("good_name", ""),
        row.get("brand", ""),
        row.get("product_type", ""),
        row.get("power_type", ""),
        row.get("category1", ""),
        row.get("category2", ""),
        row.get("title", ""),
        row.get("features", ""),
        row.get("main_category", ""),
        row.get("sub_category", "")
    ]
    return " ".join([p for p in parts if p]).lower()

def parse_winspeed_data():
    if not os.path.exists(WINSPEED_CSV_PATH):
        raise FileNotFoundError(f"ไม่พบไฟล์ {WINSPEED_CSV_PATH}")

    records = []
    with open(WINSPEED_CSV_PATH, mode="r", encoding="utf-8", errors="replace") as f:
        reader = csv.reader(f)
        headers = next(reader)
        # Headers:
        # 0: GoodID, 1: GoodCode, 2: GoodName1, 3: ราคาสินค้า, 4: ยี่ห้อ, 5: Product Type, 6: Power Type
        # 7: Category1, 8: Category2, 9: Total Stock, 10: จำนวนสินค้ากำลังเข้าทั้งหมด, 11: url, 12: link image
        # 13: title, 14: Features and Specifications, 15: Main Category, 16: Sub Category
        # 17: Stock NI, 18: Stock SH, 19: Stock PK, 20: Stock SM, 21: Stock 04, 22: Now
        for row in reader:
            if not row or len(row) < 3:
                continue
            good_id_raw = row[0].strip()
            if not good_id_raw or not good_id_raw.isdigit():
                continue

            rec = {
                "good_id": int(good_id_raw),
                "good_code": row[1].strip() if len(row) > 1 else "",
                "good_name": row[2].strip() if len(row) > 2 else "",
                "price": clean_num(row[3]) if len(row) > 3 else 0,
                "brand": row[4].strip() if len(row) > 4 else "",
                "product_type": row[5].strip() if len(row) > 5 else "",
                "power_type": row[6].strip() if len(row) > 6 else "",
                "category1": row[7].strip() if len(row) > 7 else "",
                "category2": row[8].strip() if len(row) > 8 else "",
                "total_stock": clean_num(row[9]) if len(row) > 9 else 0,
                "incoming": clean_num(row[10]) if len(row) > 10 else 0,
                "url": row[11].strip() if len(row) > 11 else "",
                "image": row[12].strip() if len(row) > 12 else "",
                "title": row[13].strip() if len(row) > 13 else "",
                "features": row[14].strip() if len(row) > 14 else "",
                "main_category": row[15].strip() if len(row) > 15 else "",
                "sub_category": row[16].strip() if len(row) > 16 else "",
                "stock_ni": clean_num(row[17]) if len(row) > 17 else 0,
                "stock_sh": clean_num(row[18]) if len(row) > 18 else 0,
                "stock_pk": clean_num(row[19]) if len(row) > 19 else 0,
                "stock_sm": clean_num(row[20]) if len(row) > 20 else 0,
                "stock_04": clean_num(row[21]) if len(row) > 21 else 0,
                "now": row[22].strip() if len(row) > 22 else "",
            }
            rec["search_text"] = (
                row[23].strip().lower() if len(row) > 23 and row[23].strip()
                else build_search_text(rec)
            )
            rec["search_text_thai"] = (
                row[24].strip().lower() if len(row) > 24 else ""
            )
            records.append(rec)

    print(f"อ่านข้อมูล Winspeed สำเร็จทั้งหมด {len(records)} รายการ")
    return records

def sync_to_supabase(records, batch_size=500):
    if not SUPABASE_KEY:
        raise RuntimeError("กรุณาระบุ SUPABASE_KEY (service-role key) ในไฟล์ .env")
    if not records:
        raise ValueError("ไม่มีข้อมูลสินค้า; ยกเลิก sync เพื่อป้องกันการล้าง catalog โดยไม่ตั้งใจ")

    supabase: Client = create_client(SUPABASE_URL, SUPABASE_KEY)
    total = len(records)
    sync_run_id = uuid.uuid4().hex
    print(f"กำลังเริ่ม Sync ข้อมูล {total} รายการเข้า Supabase (Batch ละ {batch_size} รายการ)...", flush=True)

    import time
    for i in range(0, total, batch_size):
        batch = [
            {**record, "sync_source": "winspeed_data", "sync_run_id": sync_run_id}
            for record in records[i:i + batch_size]
        ]
        success = False
        for attempt in range(3):
            try:
                supabase.table("products").upsert(batch, on_conflict="good_id").execute()
                print(f"Sync สำเร็จ: {min(i + batch_size, total)}/{total}", flush=True)
                success = True
                break
            except Exception as e:
                print(f"ข้อผิดพลาดที่ batch {i} (attempt {attempt+1}): {e}", flush=True)
                time.sleep(2)
        if not success:
            raise RuntimeError(f"Sync ล้มเหลวที่ batch {i}; จะไม่ลบข้อมูลเก่า")

    if os.getenv("PRUNE_STALE_PRODUCTS", "false").lower() == "true":
        try:
            (
                supabase.table("products")
                .delete()
                .eq("sync_source", "winspeed_data")
                .or_(f"sync_run_id.is.null,sync_run_id.neq.{sync_run_id}")
                .execute()
            )
        except Exception as exc:
            raise RuntimeError("Sync ครบแล้ว แต่ลบแถว Winspeed เก่าที่ค้างไม่สำเร็จ") from exc

    print("Sync ข้อมูล Winspeed เสร็จสิ้นเรียบร้อยแล้ว!", flush=True)

if __name__ == "__main__":
    records = parse_winspeed_data()
    if records:
        sync_to_supabase(records, batch_size=500)
    else:
        raise RuntimeError("ไม่พบข้อมูลสินค้า; ยกเลิก sync")

