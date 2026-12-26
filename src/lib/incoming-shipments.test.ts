import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  getBangkokToday,
  getShipmentLabel,
  getShipmentStep,
  groupIncomingShipments,
} from "./incoming-shipments";

const today = "2026-11-04";
const row = (overrides: Record<string, unknown>) => ({
  good_code: "SKU-1",
  vessel_name: "SHIP",
  container_closed_date: "2026-10-01",
  departure_date: "2026-10-10",
  arrival_bangkok_date: "2026-11-20",
  office_arrival_date: "2026-11-25",
  ...overrides,
});
const shipment = {
  vesselName: "SHIP",
  shipmentName: "",
  containerClosedDate: "2026-10-01",
  departureDate: "2026-10-10",
  arrivalBangkokDate: "2026-11-20",
  officeArrivalDate: "2026-11-25",
};

describe("getBangkokToday", () => {
  it("rolls over at Bangkok midnight rather than UTC midnight", () => {
    assert.equal(getBangkokToday(new Date("2026-11-04T17:30:00Z")), "2026-11-05");
  });
});

describe("getShipmentLabel", () => {
  it("prefers the vessel and falls back to the shipment name", () => {
    assert.equal(getShipmentLabel({ ...shipment, shipmentName: "Consolidate" }), "SHIP");
    assert.equal(
      getShipmentLabel({ ...shipment, vesselName: "", shipmentName: "Consolidate" }),
      "Consolidate"
    );
    assert.equal(getShipmentLabel({ ...shipment, vesselName: "" }), "");
  });
});

describe("getShipmentStep", () => {
  it("returns the latest step that has passed", () => {
    assert.equal(getShipmentStep(shipment, today), 1);
    assert.equal(getShipmentStep(shipment, "2026-11-25"), 3);
  });

  it("is before the first step until the container closes", () => {
    assert.equal(getShipmentStep(shipment, "2026-09-01"), -1);
  });

  it("tolerates a closing date entered after the departure date", () => {
    const outOfOrder = { ...shipment, containerClosedDate: "2026-11-02", departureDate: "2026-10-21" };
    assert.equal(getShipmentStep(outOfOrder, today), 1);
  });

  it("skips steps with no date", () => {
    const partial = { ...shipment, departureDate: null, arrivalBangkokDate: null, officeArrivalDate: null };
    assert.equal(getShipmentStep(partial, today), 0);
  });
});

describe("groupIncomingShipments", () => {
  const group = (rows: Record<string, unknown>[]) => groupIncomingShipments(rows, today);

  it("collapses identical rows of one shipment", () => {
    assert.equal(group([row({}), row({})]).get("SKU-1")?.length, 1);
  });

  it("keeps a shipment arriving today and drops one already delivered", () => {
    assert.equal(group([row({ office_arrival_date: today })]).has("SKU-1"), true);
    assert.equal(group([row({ office_arrival_date: "2026-11-03" })]).has("SKU-1"), false);
  });

  it("orders by arrival with unscheduled shipments last", () => {
    const grouped = group([
      row({ office_arrival_date: null, vessel_name: "UNSCHEDULED" }),
      row({ office_arrival_date: "2026-12-11", vessel_name: "LATER" }),
      row({ office_arrival_date: "2026-11-08", vessel_name: "SOONER" }),
    ]);

    assert.deepEqual(
      grouped.get("SKU-1")?.map((item) => item.vesselName),
      ["SOONER", "LATER", "UNSCHEDULED"]
    );
  });

  it("keeps a recent unscheduled shipment and drops an abandoned one", () => {
    const partial = { departure_date: null, arrival_bangkok_date: null, office_arrival_date: null };
    assert.equal(group([row({ ...partial, container_closed_date: "2026-09-11" })]).has("SKU-1"), true);
    assert.equal(group([row({ ...partial, container_closed_date: "2025-01-12" })]).has("SKU-1"), false);
  });

  it("reads rows synced before the shipment name column existed", () => {
    assert.equal(group([row({})]).get("SKU-1")?.[0].shipmentName, "");
  });

  it("keeps shipments on different consolidations apart", () => {
    const grouped = group([
      row({ vessel_name: "", shipment_name: "Consolidate A" }),
      row({ vessel_name: "", shipment_name: "Consolidate B" }),
    ]);

    assert.equal(grouped.get("SKU-1")?.length, 2);
  });

  it("ignores rows without a SKU or any date", () => {
    const noDates = {
      container_closed_date: null,
      departure_date: null,
      arrival_bangkok_date: null,
      office_arrival_date: null,
    };
    assert.equal(group([row({ good_code: "" }), row(noDates)]).size, 0);
  });
});
