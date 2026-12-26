import os
import sys
import types
import unittest
from datetime import datetime, timezone

os.environ["GOOGLE_SHEET_COLUMN_OFFSET"] = "0"

if "googleapiclient.discovery" not in sys.modules:
    googleapiclient = types.ModuleType("googleapiclient")
    discovery = types.ModuleType("googleapiclient.discovery")
    discovery.build = lambda *args, **kwargs: None
    googleapiclient.discovery = discovery
    sys.modules["googleapiclient"] = googleapiclient
    sys.modules["googleapiclient.discovery"] = discovery

import main


class StockAttributeSyncTests(unittest.TestCase):
    def test_parses_requested_stock_columns_by_good_id(self):
        attributes = main.parse_stock_attributes(
            [[101, "SKU", "Name", "Market name", "", "", "PCS", "", "Equipment"]]
        )

        self.assertEqual(attributes[101], ("Market name", "Equipment", "PCS"))

    def test_enriches_product_record_and_preserves_missing_as_null(self):
        now = datetime.now(timezone.utc)
        source_row = [
            101, "SKU", "Name", "10", "Brand", "Type", "Power", "Cat1", "Cat2",
            "5", "2", "url", "image", "title", "features", "main", "sub",
            "1", "1", "1", "1", "1", "now", "search", "thai",
        ]

        enriched = main.parse_records(
            [source_row], "run-id", now, {101: ("Market name", "Equipment", "PCS")}
        )[0]
        missing = main.parse_records([source_row], "run-id", now, {})[0]

        self.assertEqual(enriched[3:6], ("Market name", "Equipment", "PCS"))
        self.assertEqual(missing[3:6], (None, None, None))

    def test_parses_warehouse_locations(self):
        now = datetime.now(timezone.utc)

        locations = main.parse_warehouse_locations(
            [[4, 162052, "ADC1-DG-10LC", "Stock NI", "ni", "niw", "1.5"]],
            "run-id",
            now,
        )

        self.assertEqual(locations[0][0:6], (4, 162052, "ADC1-DG-10LC", "Stock NI", "ni", "niw"))
        self.assertEqual(locations[0][6], main.Decimal("1.5"))
        self.assertEqual(locations[0][7:], ("run-id", now))


class FakeSheets:
    """Serves a fixed sheet through the values().get().execute() call chain."""

    def __init__(self, sheet_rows):
        self.sheet_rows = sheet_rows
        self.ranges = []
        self.num_retries = []

    def spreadsheets(self):
        return self

    def values(self):
        return self

    def get(self, spreadsheetId, range, valueRenderOption):
        self.ranges.append(range)
        return self

    def execute(self, num_retries=0):
        self.num_retries.append(num_retries)
        cells = self.ranges[-1].split("!")[1].split(":")
        first_row = int(main.re.sub(r"\D", "", cells[0]))
        last_row = int(main.re.sub(r"\D", "", cells[1]))
        page = self.sheet_rows[first_row - 1 : last_row]
        return {"values": page} if page else {}


class LoadSheetRowsTests(unittest.TestCase):
    def test_full_sync_fits_the_read_quota(self):
        # Row counts from the production sync that exceeded 60 reads per minute.
        tabs = [
            ("winspeed_data!A:Z", 50500),
            ("'Stock all new'!A:I", 50500),
            ("Warehouse_Location!A:G", 24500),
            ("user!A:D", 300),
        ]
        total_requests = 0
        for sheet_range, row_count in tabs:
            sheet_rows = [[index] for index in range(row_count)]
            sheets = FakeSheets(sheet_rows)

            rows = main.load_sheet_rows(sheets, "sheet-id", sheet_range)

            self.assertEqual(rows, sheet_rows[1:])
            total_requests += len(sheets.ranges)
        self.assertLess(total_requests, 60)

    def test_reads_past_a_full_page_and_skips_only_the_header(self):
        sheet_rows = [[index] for index in range(main.SHEET_PAGE_SIZE + 1)]
        sheets = FakeSheets(sheet_rows)

        rows = main.load_sheet_rows(sheets, "sheet-id", "tab!A:B")

        self.assertEqual(rows, sheet_rows[1:])
        self.assertEqual(len(sheets.ranges), 2)

    def test_retries_each_page_read(self):
        sheets = FakeSheets([["header"], ["row"]])

        main.load_sheet_rows(sheets, "sheet-id", "tab!A:B")

        self.assertEqual(sheets.num_retries, [main.SHEET_READ_RETRIES])


class ParseSheetDateTests(unittest.TestCase):
    def test_reads_sheet_serial_numbers(self):
        self.assertEqual(main.parse_sheet_date(46000), main.date(2025, 12, 9))

    def test_reads_day_first_and_iso_text(self):
        self.assertEqual(main.parse_sheet_date("15/11/2026"), main.date(2026, 11, 15))
        self.assertEqual(main.parse_sheet_date("2026-11-15"), main.date(2026, 11, 15))

    def test_reads_us_style_text_that_cannot_be_day_first(self):
        self.assertEqual(main.parse_sheet_date("01/20/2026"), main.date(2026, 1, 20))
        self.assertEqual(main.parse_sheet_date("01/28/2026"), main.date(2026, 1, 28))

    def test_ambiguous_text_stays_day_first(self):
        self.assertEqual(main.parse_sheet_date("05/01/2026"), main.date(2026, 1, 5))

    def test_converts_buddhist_years(self):
        self.assertEqual(main.parse_sheet_date("15/11/2569"), main.date(2026, 11, 15))
        self.assertEqual(main.parse_sheet_date("15/11/69"), main.date(2026, 11, 15))

    def test_short_gregorian_year(self):
        self.assertEqual(main.parse_sheet_date("15/11/26"), main.date(2026, 11, 15))

    def test_leaves_non_dates_blank(self):
        for value in ("", None, "TBA", "ปลาย พ.ย.", "31/02/2026", "13/13/2026", 5, True):
            self.assertIsNone(main.parse_sheet_date(value))


class ParseIncomingShipmentsTests(unittest.TestCase):
    header = [
        "GoodID", "GoodCode", "ปิดตู้วันที่",
        "วันที่สินค้าออกจากเมืองนอก (โดยประมาณ)",
        "วันที่สินค้าถึงกรุงเทพ(โดยประมาณ)",
        "สินค้าเข้าออฟฟิศวันที่", "ชื่อเรือ",
    ]

    def parse(self, rows):
        return main.parse_incoming_shipments(rows, "run-id", "now")

    def test_maps_columns_by_header_and_keeps_the_sheet_row(self):
        shipments = self.parse([
            self.header,
            [101, "SKU-1", "01/11/2026", "02/11/2026", "20/11/2026", "22/11/2026", " EVER GIVEN "],
        ])

        self.assertEqual(shipments, [(
            2, 101, "SKU-1",
            main.date(2026, 11, 1), main.date(2026, 11, 2),
            main.date(2026, 11, 20), main.date(2026, 11, 22),
            "EVER GIVEN", "", "run-id", "now",
        )])

    def test_finds_reordered_columns_below_a_title_and_with_wrapped_headers(self):
        reordered = list(reversed(self.header))
        reordered[0] = "ชื่อ เรือ"
        reordered[2] = "วันที่สินค้าถึงกรุงเทพ\n(โดยประมาณ)"
        row = ["SHIP", "22/11/2026", "20/11/2026", "02/11/2026", "01/11/2026", "SKU-1", 101]

        shipments = self.parse([["Incoming plan"], [], reordered, row])

        self.assertEqual(shipments[0][0:3], (4, 101, "SKU-1"))
        self.assertEqual(shipments[0][5], main.date(2026, 11, 20))
        self.assertEqual(shipments[0][7], "SHIP")

    def test_reads_the_optional_shipment_name(self):
        header = self.header + ["Shipment name"]

        shipments = self.parse([header, [101, "SKU-1", "01/11/2026", "", "", "", "", " Consolidate 9-20 "]])

        self.assertEqual(shipments[0][7:9], ("", "Consolidate 9-20"))

    def test_reads_the_sku_from_the_model_column(self):
        header = ["MODEL"] + self.header[2:]

        shipments = self.parse([header, [" ADC1-MS-3000 ", "", "", "", "", "SHIP"]])

        self.assertEqual(shipments[0][1:3], (None, "ADC1-MS-3000"))

    def test_skips_blank_rows_and_handles_short_rows(self):
        shipments = self.parse([self.header, [101, "SKU-1"], [102, "SKU-2", "01/11/2026"]])

        self.assertEqual(len(shipments), 1)
        self.assertEqual(shipments[0][0:4], (3, 102, "SKU-2", main.date(2026, 11, 1)))
        self.assertEqual(shipments[0][7], "")

    def test_keeps_a_row_whose_date_is_unreadable(self):
        shipments = self.parse([self.header, [101, "SKU-1", "TBA", "", "", "", "SHIP"]])

        self.assertIsNone(shipments[0][3])
        self.assertEqual(shipments[0][7], "SHIP")

    def test_keeps_rows_when_the_product_key_is_missing_or_invalid(self):
        header = self.header[2:]
        self.assertIsNone(self.parse([header, ["01/11/2026", "", "", "", "SHIP"]])[0][1])
        shipments = self.parse([self.header, ["n/a", "SKU-1", "", "", "", "", "SHIP"]])
        self.assertEqual(shipments[0][1:3], (None, "SKU-1"))

    def test_skips_a_row_with_only_a_shipment_name(self):
        header = self.header + ["Shipment name"]
        rows = [[101, "SKU-1", "", "", "", "", "SHIP", ""], [102, "SKU-2", "", "", "", "", "", "Only"]]

        self.assertEqual(len(self.parse([header] + rows)), 1)

    def test_reads_the_estimated_headers_and_ignores_the_later_bare_office_column(self):
        # Layout of the live tab after the "(โดยประมาณ)" rename (Nov 2026).
        header = [
            "MODEL", "Shipment name",
            "ปิดตู้วันที่ (โดยประมาณ)",
            "วันที่สินค้าออกจากเมืองนอก (โดยประมาณ)",
            "วันที่สินค้าถึงกรุงเทพ(โดยประมาณ)",
            "สินค้าเข้าออฟฟิศวันที่ (โดยประมาณ)",
            "ชื่อเรือ",
            "ปิดตู้วันที่ (จริง)",
            "สินค้าเข้าออฟฟิศวันที่",
        ]
        row = ["SKU-1", "Consolidate 9-2025", "26/12/2025", "05/01/2026",
               "12/01/2026", "15/01/2026", "CUL V.2601S", "27/12/2025", "01/02/2026"]

        shipments = self.parse([header, row])

        self.assertEqual(shipments[0][2:8], (
            "SKU-1",
            main.date(2025, 12, 26), main.date(2026, 1, 5),
            main.date(2026, 1, 12), main.date(2026, 1, 15),
            "CUL V.2601S",
        ))

    def test_refuses_a_tab_without_required_headers(self):
        self.assertIsNone(self.parse([["GoodID", "ชื่อเรือ"], [101, "SHIP"]]))

    def test_refuses_an_empty_tab_so_existing_rows_survive(self):
        self.assertIsNone(self.parse([]))
        self.assertIsNone(self.parse([self.header]))


class LoadIncomingShipmentsTests(unittest.TestCase):
    def test_a_read_failure_does_not_stop_the_sync(self):
        class BrokenSheets(FakeSheets):
            def execute(self, num_retries=0):
                raise RuntimeError("Unable to parse range: incoming!A1:AZ5000")

        self.assertIsNone(
            main.load_incoming_shipments(BrokenSheets([]), "sheet-id", "run-id", "now")
        )

    def test_keeps_the_header_row_for_column_lookup(self):
        sheets = FakeSheets([ParseIncomingShipmentsTests.header, [101, "SKU-1", "", "", "", "", "SHIP"]])

        shipments = main.load_incoming_shipments(sheets, "sheet-id", "run-id", "now")

        self.assertEqual(shipments[0][0:3], (2, 101, "SKU-1"))


if __name__ == "__main__":
    unittest.main()
