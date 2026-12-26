"""Bulk sync the Winspeed Google Sheet tab to Supabase Postgres."""

import os
import re
import uuid
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation

import google.auth
import psycopg
from googleapiclient.discovery import build


SHEET_SCOPE = "https://www.googleapis.com/auth/spreadsheets.readonly"
SHEET_RANGE = os.getenv("GOOGLE_SHEET_RANGE", "winspeed_data!A:Z")
STOCK_SHEET_RANGE = os.getenv("GOOGLE_STOCK_SHEET_RANGE", "'Stock all new'!A:I")
WAREHOUSE_LOCATION_RANGE = os.getenv(
    "GOOGLE_WAREHOUSE_LOCATION_RANGE", "Warehouse_Location!A:G"
)
INCOMING_RANGE = os.getenv("GOOGLE_INCOMING_SHEET_RANGE", "incoming!A:AZ")
# Columns are located by header so the tab can be rearranged by hand.
# Each date lists accepted names, preferred first: the tab later gained
# "(โดยประมาณ)" headers, and the bare office-arrival name now also labels an
# unrelated column further right, so the new names must win.
INCOMING_DATE_HEADERS = (
    ("ปิดตู้วันที่ (โดยประมาณ)", "ปิดตู้วันที่"),
    ("วันที่สินค้าออกจากเมืองนอก (โดยประมาณ)",),
    ("วันที่สินค้าถึงกรุงเทพ(โดยประมาณ)",),
    ("สินค้าเข้าออฟฟิศวันที่ (โดยประมาณ)", "สินค้าเข้าออฟฟิศวันที่"),
)
INCOMING_VESSEL_HEADER = "ชื่อเรือ"
# Optional: identifies the shipment on rows that have no vessel yet.
INCOMING_SHIPMENT_NAME_HEADER = "Shipment name"
INCOMING_GOOD_ID_HEADERS = ("goodid",)
# The incoming tab labels the SKU column "MODEL".
INCOMING_GOOD_CODE_HEADERS = ("model", "goodcode", "sku", "รหัสสินค้า", "productcode", "itemcode")
INCOMING_HEADER_SCAN_ROWS = 10
SHEET_EPOCH = date(1899, 12, 30)
SYNC_SOURCE = "winspeed_data"
# Sheets allows 60 read requests per minute. One sync reads about 125,000 rows
# across all tabs, so pages must stay large enough to fit within that quota.
SHEET_PAGE_SIZE = 5000
# Exponential backoff on 429 and 5xx; eight retries can outlast a quota minute.
SHEET_READ_RETRIES = 8

PRODUCT_COLUMNS = (
    "good_id, good_code, good_name, good_market_name, category, unit_name, "
    "price, brand, product_type, power_type, "
    "category1, category2, total_stock, incoming, url, image, title, features, "
    "main_category, sub_category, stock_ni, stock_sh, stock_pk, stock_sm, "
    "stock_04, now, search_text, search_text_thai, sync_source, sync_run_id, updated_at"
)

UPSERT_SQL = """
    INSERT INTO public.products ({columns})
    SELECT {columns} FROM winspeed_stage
    WHERE true
    ON CONFLICT (good_id) DO UPDATE SET
        good_code = EXCLUDED.good_code,
        good_name = EXCLUDED.good_name,
        good_market_name = COALESCE(EXCLUDED.good_market_name, products.good_market_name),
        category = COALESCE(EXCLUDED.category, products.category),
        unit_name = COALESCE(EXCLUDED.unit_name, products.unit_name),
        price = EXCLUDED.price,
        brand = EXCLUDED.brand,
        product_type = EXCLUDED.product_type,
        power_type = EXCLUDED.power_type,
        category1 = EXCLUDED.category1,
        category2 = EXCLUDED.category2,
        total_stock = EXCLUDED.total_stock,
        incoming = EXCLUDED.incoming,
        url = EXCLUDED.url,
        image = EXCLUDED.image,
        title = EXCLUDED.title,
        features = EXCLUDED.features,
        main_category = EXCLUDED.main_category,
        sub_category = EXCLUDED.sub_category,
        stock_ni = EXCLUDED.stock_ni,
        stock_sh = EXCLUDED.stock_sh,
        stock_pk = EXCLUDED.stock_pk,
        stock_sm = EXCLUDED.stock_sm,
        stock_04 = EXCLUDED.stock_04,
        now = EXCLUDED.now,
        search_text = EXCLUDED.search_text,
        search_text_thai = EXCLUDED.search_text_thai,
        sync_source = EXCLUDED.sync_source,
        sync_run_id = EXCLUDED.sync_run_id,
        updated_at = EXCLUDED.updated_at
""".format(columns=PRODUCT_COLUMNS)


def text(value):
    return "" if value is None else str(value).strip()


def number(value):
    cleaned = text(value).replace(",", "")
    if not cleaned:
        return Decimal(0)
    try:
        return Decimal(cleaned)
    except InvalidOperation as exc:
        raise ValueError("Invalid numeric value in source sheet: " + cleaned) from exc


def build_search_text(fields):
    return " ".join(value for value in fields if value).lower()


def warn(message):
    # GitHub Actions shows this as an annotation on the run summary.
    print("::warning::" + message, flush=True)


def load_sheet_rows(sheets, spreadsheet_id, sheet_range, keep_header=False):
    sheet_prefix, columns = sheet_range.rsplit("!", 1)
    first_column, last_column = columns.split(":", 1)
    page_size = SHEET_PAGE_SIZE
    rows = []
    start_row = 1
    while True:
        end_row = start_row + page_size - 1
        page_range = "{}!{}{}:{}{}".format(
            sheet_prefix, first_column, start_row, last_column, end_row
        )
        response = (
            sheets.spreadsheets()
            .values()
            .get(
                spreadsheetId=spreadsheet_id,
                range=page_range,
                valueRenderOption="UNFORMATTED_VALUE",
            )
            .execute(num_retries=SHEET_READ_RETRIES)
        )
        page = response.get("values", [])
        if start_row == 1 and page and not keep_header:
            page = page[1:]  # Skip the header row.
        rows.extend(page)
        print("Read sheet rows through {}".format(end_row), flush=True)
        if len(response.get("values", [])) < page_size:
            break
        start_row = end_row + 1
    return rows


def parse_users(rows, sync_run_id, updated_at):
    users_by_email = {}
    for row in rows:
        row = list(row) + [""] * max(0, 4 - len(row))
        email = text(row[2]).lower()
        if not email or "@" not in email or email.startswith("@"):
            continue
        users_by_email[email] = (
            email,
            text(row[0]),
            text(row[1]),
            text(row[3]).lower(),
            sync_run_id,
            updated_at,
        )
    if not users_by_email:
        raise RuntimeError("No valid users found; refusing to clear the app user allowlist.")
    return list(users_by_email.values())


def parse_stock_attributes(rows):
    attributes_by_id = {}
    duplicate_count = 0
    for sheet_row, row in enumerate(rows, start=2):
        row = list(row) + [""] * max(0, 9 - len(row))
        try:
            good_id_decimal = number(row[0])
            good_id = int(good_id_decimal)
            if good_id_decimal != good_id or good_id <= 0:
                continue
        except (ValueError, InvalidOperation):
            print("Skipping invalid Stock all new GoodID at sheet row " + str(sheet_row), flush=True)
            continue
        if good_id in attributes_by_id:
            duplicate_count += 1
            continue
        attributes_by_id[good_id] = (
            text(row[3]),  # GoodMarketName (D)
            text(row[8]),  # หมวด (I)
            text(row[6]),  # หน่วยนับสินค้า (G)
        )
    if duplicate_count:
        print("Skipped duplicate Stock all new GoodID rows: " + str(duplicate_count), flush=True)
    return attributes_by_id


def parse_warehouse_locations(rows, sync_run_id, updated_at):
    locations_by_id = {}
    duplicate_count = 0
    for sheet_row, row in enumerate(rows, start=2):
        row = list(row) + [""] * max(0, 7 - len(row))
        try:
            source_id_decimal = number(row[0])
            source_id = int(source_id_decimal)
            good_id_decimal = number(row[1])
            good_id = int(good_id_decimal)
            if (
                source_id_decimal != source_id
                or source_id <= 0
                or good_id_decimal != good_id
                or good_id <= 0
            ):
                continue
        except (ValueError, InvalidOperation):
            print(
                "Skipping invalid Warehouse_Location row " + str(sheet_row),
                flush=True,
            )
            continue
        if source_id in locations_by_id:
            duplicate_count += 1
            continue
        locations_by_id[source_id] = (
            source_id,
            good_id,
            text(row[2]),
            text(row[3]),
            text(row[4]),
            text(row[5]),
            number(row[6]),
            sync_run_id,
            updated_at,
        )
    if duplicate_count:
        print("Skipped duplicate Warehouse_Location IDs: " + str(duplicate_count), flush=True)
    if not locations_by_id:
        raise RuntimeError(
            "No valid Warehouse_Location rows found; refusing to clear existing locations."
        )
    return list(locations_by_id.values())


def normalize_header(value):
    return re.sub(r"\s+", "", text(value)).lower()


def parse_sheet_date(value):
    """Returns a date, or None when the cell is not a recognizable date."""
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        # UNFORMATTED_VALUE returns date cells as days since the sheet epoch.
        if not 20000 <= value <= 80000:
            return None
        return SHEET_EPOCH + timedelta(days=int(value))

    cleaned = text(value)
    day_first = re.fullmatch(r"(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})", cleaned)
    year_first = re.fullmatch(r"(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})", cleaned)
    if day_first:
        day, month, year = (int(part) for part in day_first.groups())
        # The incoming tab also holds US-style text such as "01/20/2026".
        if month > 12 >= day:
            day, month = month, day
    elif year_first:
        year, month, day = (int(part) for part in year_first.groups())
    else:
        return None

    if year < 50:
        year += 2000
    elif year < 100:
        year += 2500  # Two-digit Buddhist year, converted below.
    if year >= 2400:
        year -= 543
    try:
        return date(year, month, day)
    except ValueError:
        return None


def find_column(columns, names):
    return next(
        (columns[normalize_header(name)] for name in names if normalize_header(name) in columns),
        None,
    )


def find_incoming_header(rows):
    required = list(INCOMING_DATE_HEADERS) + [(INCOMING_VESSEL_HEADER,)]
    for index, row in enumerate(rows[:INCOMING_HEADER_SCAN_ROWS]):
        columns = {}
        for column, value in enumerate(row):
            columns.setdefault(normalize_header(value), column)
        if all(find_column(columns, names) is not None for names in required):
            return index, columns
    return None, None


def parse_incoming_shipments(rows, sync_run_id, updated_at):
    """Returns shipment rows, or None when the tab cannot be trusted."""
    header_index, columns = find_incoming_header(rows)
    if header_index is None:
        warn(
            "Skipping incoming sync: required headers not found. Expected one of each: "
            + str(list(INCOMING_DATE_HEADERS) + [INCOMING_VESSEL_HEADER])
            + ". First row: "
            + str(rows[0] if rows else [])
        )
        return None

    date_columns = [find_column(columns, names) for names in INCOMING_DATE_HEADERS]
    vessel_column = columns[normalize_header(INCOMING_VESSEL_HEADER)]
    shipment_name_column = columns.get(normalize_header(INCOMING_SHIPMENT_NAME_HEADER))
    good_id_column = next(
        (columns[h] for h in INCOMING_GOOD_ID_HEADERS if h in columns), None
    )
    good_code_column = next(
        (columns[h] for h in INCOMING_GOOD_CODE_HEADERS if h in columns), None
    )
    if good_id_column is None and good_code_column is None:
        warn(
            "Incoming tab has no GoodID or SKU column; rows cannot link to products. "
            "Headers: " + str(rows[header_index])
        )
    else:
        print(
            "Incoming product key columns: GoodID={}, SKU={}".format(
                good_id_column, good_code_column
            ),
            flush=True,
        )

    shipments = []
    unreadable_dates = []
    for offset, row in enumerate(rows[header_index + 1 :], start=header_index + 2):
        cell = lambda column: row[column] if column is not None and column < len(row) else ""
        raw_dates = [cell(column) for column in date_columns]
        vessel_name = text(cell(vessel_column))
        if not vessel_name and not any(text(value) for value in raw_dates):
            continue

        dates = [parse_sheet_date(value) for value in raw_dates]
        unreadable_dates.extend(
            text(value)
            for value, parsed in zip(raw_dates, dates)
            if text(value) and parsed is None
        )

        good_id = None
        try:
            good_id_value = number(cell(good_id_column))
            if good_id_value > 0 and good_id_value == int(good_id_value):
                good_id = int(good_id_value)
        except (ValueError, InvalidOperation, OverflowError):
            pass

        shipments.append(
            (
                offset,
                good_id,
                text(cell(good_code_column)),
                *dates,
                vessel_name,
                text(cell(shipment_name_column)),
                sync_run_id,
                updated_at,
            )
        )

    if unreadable_dates:
        warn(
            "Incoming dates left blank because they are not dates: {} cells, e.g. {}".format(
                len(unreadable_dates), unreadable_dates[:5]
            )
        )
    if not shipments:
        warn("Skipping incoming sync: no data rows found; keeping existing rows.")
        return None
    return shipments


def load_incoming_shipments(sheets, spreadsheet_id, sync_run_id, updated_at):
    print("Reading Google Sheet range " + INCOMING_RANGE, flush=True)
    try:
        rows = load_sheet_rows(sheets, spreadsheet_id, INCOMING_RANGE, keep_header=True)
    except Exception as exc:  # Shipment dates must never block the product sync.
        warn("Skipping incoming sync: could not read the tab: " + str(exc))
        return None
    return parse_incoming_shipments(rows, sync_run_id, updated_at)


def parse_records(rows, sync_run_id, updated_at, stock_attributes=None):
    records_by_id = {}
    stock_attributes = stock_attributes or {}
    duplicate_count = 0
    column_offset = int(os.getenv("GOOGLE_SHEET_COLUMN_OFFSET", "0"))
    if column_offset not in (0, 1):
        raise ValueError("GOOGLE_SHEET_COLUMN_OFFSET must be 0 or 1")

    def source_col(index):
        # Some source tabs contain an extra, unnamed column after GoodID.
        return index if index == 0 else index + column_offset

    for sheet_row, row in enumerate(rows, start=2):
        row = list(row) + [""] * max(0, 26 - len(row))
        good_id_value = text(row[source_col(0)])
        if not good_id_value:
            continue
        try:
            good_id_decimal = number(good_id_value)
            good_id = int(good_id_decimal)
            if good_id_decimal != good_id or good_id <= 0:
                continue
        except (ValueError, InvalidOperation):
            print("Skipping invalid GoodID at sheet row " + str(sheet_row), flush=True)
            continue

        good_code = text(row[source_col(1)])
        good_name = text(row[source_col(2)])
        brand = text(row[source_col(4)])
        product_type = text(row[source_col(5)])
        power_type = text(row[source_col(6)])
        category1 = text(row[source_col(7)])
        category2 = text(row[source_col(8)])
        title = text(row[source_col(13)])
        features = text(row[source_col(14)])
        main_category = text(row[source_col(15)])
        sub_category = text(row[source_col(16)])
        search_text = text(row[source_col(23)]).lower() or build_search_text(
            [
                good_code,
                good_name,
                brand,
                product_type,
                power_type,
                category1,
                category2,
                title,
                features,
                main_category,
                sub_category,
            ]
        )
        good_market_name, category, unit_name = stock_attributes.get(
            good_id, (None, None, None)
        )

        record = (
            good_id,
            good_code,
            good_name,
            good_market_name,
            category,
            unit_name,
            number(row[source_col(3)]),
            brand,
            product_type,
            power_type,
            category1,
            category2,
            number(row[source_col(9)]),
            number(row[source_col(10)]),
            text(row[source_col(11)]),
            text(row[source_col(12)]),
            title,
            features,
            main_category,
            sub_category,
            number(row[source_col(17)]),
            number(row[source_col(18)]),
            number(row[source_col(19)]),
            number(row[source_col(20)]),
            number(row[source_col(21)]),
            text(row[source_col(22)]),
            search_text,
            text(row[source_col(24)]).lower(),
            SYNC_SOURCE,
            sync_run_id,
            updated_at,
        )
        if good_id in records_by_id:
            duplicate_count += 1
            continue  # Match the Apps Script behavior: keep the first row.
        records_by_id[good_id] = record

    if duplicate_count:
        print("Skipped duplicate GoodID rows: " + str(duplicate_count), flush=True)
    return list(records_by_id.values())


def sync_products(
    records, users, warehouse_locations, database_url, prune_stale, incoming_shipments=None
):
    if not records:
        raise RuntimeError("No valid product rows found; refusing to sync an empty catalog.")

    create_stage_sql = """
        CREATE TEMP TABLE winspeed_stage (
            good_id bigint PRIMARY KEY,
            good_code text, good_name text, good_market_name text,
            category text, unit_name text, price numeric, brand text,
            product_type text, power_type text, category1 text, category2 text,
            total_stock numeric, incoming numeric, url text, image text,
            title text, features text, main_category text, sub_category text,
            stock_ni numeric, stock_sh numeric, stock_pk numeric, stock_sm numeric,
            stock_04 numeric, now text, search_text text, search_text_thai text,
            sync_source text, sync_run_id text, updated_at timestamptz
        ) ON COMMIT DROP
    """
    copy_sql = "COPY winspeed_stage ({}) FROM STDIN".format(PRODUCT_COLUMNS)
    user_columns = "email, name, empcode, working_status, sync_run_id, updated_at"
    create_user_stage_sql = """
        CREATE TEMP TABLE app_user_stage (
            email text PRIMARY KEY,
            name text NOT NULL,
            empcode text NOT NULL,
            working_status text NOT NULL,
            sync_run_id uuid,
            updated_at timestamptz NOT NULL
        ) ON COMMIT DROP
    """
    user_copy_sql = "COPY app_user_stage ({}) FROM STDIN".format(user_columns)
    warehouse_location_columns = (
        "id, good_id, good_code, stock_code, inve_code, loca_code, remaqty, "
        "sync_run_id, updated_at"
    )
    create_warehouse_location_stage_sql = """
        CREATE TEMP TABLE warehouse_location_stage (
            id bigint PRIMARY KEY,
            good_id bigint NOT NULL,
            good_code text,
            stock_code text,
            inve_code text,
            loca_code text,
            remaqty numeric,
            sync_run_id text NOT NULL,
            updated_at timestamptz NOT NULL
        ) ON COMMIT DROP
    """
    warehouse_location_copy_sql = "COPY warehouse_location_stage ({}) FROM STDIN".format(
        warehouse_location_columns
    )
    incoming_columns = (
        "sheet_row, good_id, good_code, container_closed_date, departure_date, "
        "arrival_bangkok_date, office_arrival_date, vessel_name, shipment_name, "
        "sync_run_id, updated_at"
    )
    upsert_count = 0
    with psycopg.connect(database_url, connect_timeout=30) as connection:
        with connection.cursor() as cursor:
            cursor.execute("SET LOCAL statement_timeout = '10min'")
            cursor.execute(
                """
                ALTER TABLE public.products
                    ADD COLUMN IF NOT EXISTS good_market_name text,
                    ADD COLUMN IF NOT EXISTS category text,
                    ADD COLUMN IF NOT EXISTS unit_name text
                """
            )
            cursor.execute(
                """
                CREATE TABLE IF NOT EXISTS public.warehouse_locations (
                    id bigint PRIMARY KEY,
                    good_id bigint NOT NULL,
                    good_code text,
                    stock_code text,
                    inve_code text,
                    loca_code text,
                    remaqty numeric DEFAULT 0,
                    sync_run_id text,
                    updated_at timestamptz DEFAULT now()
                );
                CREATE INDEX IF NOT EXISTS idx_warehouse_locations_good_id
                    ON public.warehouse_locations(good_id);
                CREATE INDEX IF NOT EXISTS idx_warehouse_locations_good_code
                    ON public.warehouse_locations(good_code);
                CREATE INDEX IF NOT EXISTS idx_warehouse_locations_location
                    ON public.warehouse_locations(stock_code, inve_code, loca_code)
                """
            )
            cursor.execute(
                """
                CREATE TABLE IF NOT EXISTS public.incoming_shipments (
                    sheet_row bigint PRIMARY KEY,
                    good_id bigint,
                    good_code text,
                    container_closed_date date,
                    departure_date date,
                    arrival_bangkok_date date,
                    office_arrival_date date,
                    vessel_name text,
                    shipment_name text,
                    sync_run_id text,
                    updated_at timestamptz DEFAULT now()
                );
                ALTER TABLE public.incoming_shipments
                    ADD COLUMN IF NOT EXISTS shipment_name text;
                CREATE INDEX IF NOT EXISTS idx_incoming_shipments_good_id
                    ON public.incoming_shipments(good_id);
                CREATE INDEX IF NOT EXISTS idx_incoming_shipments_good_code
                    ON public.incoming_shipments(good_code);
                ALTER TABLE public.incoming_shipments ENABLE ROW LEVEL SECURITY;
                DROP POLICY IF EXISTS "Public incoming shipments read"
                    ON public.incoming_shipments;
                CREATE POLICY "Public incoming shipments read"
                    ON public.incoming_shipments FOR SELECT TO anon, authenticated
                    USING (true);
                REVOKE ALL ON TABLE public.incoming_shipments
                    FROM public, anon, authenticated;
                GRANT SELECT ON TABLE public.incoming_shipments TO anon, authenticated
                """
            )
            cursor.execute(create_stage_sql)
            with cursor.copy(copy_sql) as copy:
                for record in records:
                    copy.write_row(record)
            cursor.execute(UPSERT_SQL)
            upsert_count = cursor.rowcount
            cursor.execute(create_user_stage_sql)
            with cursor.copy(user_copy_sql) as copy:
                for user in users:
                    copy.write_row(user)
            cursor.execute(
                """
                INSERT INTO public.app_users ({columns})
                SELECT {columns} FROM app_user_stage
                WHERE true
                ON CONFLICT (email) DO UPDATE SET
                    name = EXCLUDED.name,
                    empcode = EXCLUDED.empcode,
                    working_status = EXCLUDED.working_status,
                    sync_run_id = EXCLUDED.sync_run_id,
                    updated_at = EXCLUDED.updated_at
                """.format(columns=user_columns)
            )
            cursor.execute(
                "DELETE FROM public.app_users WHERE sync_run_id IS DISTINCT FROM %s",
                (users[0][4],),
            )
            print("Synced app users: " + str(len(users)), flush=True)
            cursor.execute(create_warehouse_location_stage_sql)
            with cursor.copy(warehouse_location_copy_sql) as copy:
                for location in warehouse_locations:
                    copy.write_row(location)
            cursor.execute(
                """
                INSERT INTO public.warehouse_locations ({columns})
                SELECT {columns} FROM warehouse_location_stage
                WHERE true
                ON CONFLICT (id) DO UPDATE SET
                    good_id = EXCLUDED.good_id,
                    good_code = EXCLUDED.good_code,
                    stock_code = EXCLUDED.stock_code,
                    inve_code = EXCLUDED.inve_code,
                    loca_code = EXCLUDED.loca_code,
                    remaqty = EXCLUDED.remaqty,
                    sync_run_id = EXCLUDED.sync_run_id,
                    updated_at = EXCLUDED.updated_at
                """.format(columns=warehouse_location_columns)
            )
            cursor.execute(
                "DELETE FROM public.warehouse_locations WHERE sync_run_id IS DISTINCT FROM %s",
                (warehouse_locations[0][7],),
            )
            print("Synced warehouse locations: " + str(len(warehouse_locations)), flush=True)
            if incoming_shipments is not None:
                # Rows have no stable ID, so each run replaces the whole table.
                cursor.execute("DELETE FROM public.incoming_shipments")
                with cursor.copy(
                    "COPY public.incoming_shipments ({}) FROM STDIN".format(incoming_columns)
                ) as copy:
                    for shipment in incoming_shipments:
                        copy.write_row(shipment)
                print("Synced incoming shipments: " + str(len(incoming_shipments)), flush=True)
            if prune_stale:
                cursor.execute(
                    """
                    DELETE FROM public.products
                    WHERE sync_source = %s
                      AND (sync_run_id IS NULL OR sync_run_id <> %s)
                    """,
                    (SYNC_SOURCE, records[0][-2]),
                )
                print("Removed stale Winspeed rows: " + str(cursor.rowcount), flush=True)
    return upsert_count


def main():
    database_url = os.environ["DATABASE_URL"]
    spreadsheet_id = os.environ["GOOGLE_SHEET_ID"]
    credentials, _ = google.auth.default(scopes=[SHEET_SCOPE])
    sheets = build("sheets", "v4", credentials=credentials, cache_discovery=False)
    sync_run_id = str(uuid.uuid4())
    updated_at = datetime.now(timezone.utc)

    print("Reading Google Sheet range " + SHEET_RANGE, flush=True)
    source_rows = load_sheet_rows(sheets, spreadsheet_id, SHEET_RANGE)
    print("Reading Google Sheet range " + STOCK_SHEET_RANGE, flush=True)
    stock_rows = load_sheet_rows(sheets, spreadsheet_id, STOCK_SHEET_RANGE)
    stock_attributes = parse_stock_attributes(stock_rows)
    records = parse_records(source_rows, sync_run_id, updated_at, stock_attributes)
    print("Reading Google Sheet range " + WAREHOUSE_LOCATION_RANGE, flush=True)
    warehouse_location_rows = load_sheet_rows(
        sheets, spreadsheet_id, WAREHOUSE_LOCATION_RANGE
    )
    warehouse_locations = parse_warehouse_locations(
        warehouse_location_rows, sync_run_id, updated_at
    )
    users_range = os.getenv("GOOGLE_USER_SHEET_RANGE", "user!A:D")
    user_rows = load_sheet_rows(sheets, spreadsheet_id, users_range)
    users = parse_users(user_rows, sync_run_id, updated_at)
    incoming_shipments = load_incoming_shipments(
        sheets, spreadsheet_id, sync_run_id, updated_at
    )
    print(
        "Prepared {} unique products, {} Stock all new mappings, {} warehouse "
        "locations, and {} users; "
        "starting transactional COPY + upsert".format(
            len(records), len(stock_attributes), len(warehouse_locations), len(users)
        ),
        flush=True,
    )

    prune_stale = os.getenv("PRUNE_STALE_PRODUCTS", "false").lower() == "true"
    affected = sync_products(
        records, users, warehouse_locations, database_url, prune_stale, incoming_shipments
    )
    print("Sync completed successfully. Upserted {} products.".format(affected), flush=True)


if __name__ == "__main__":
    main()
