import { IncomingShipment } from "@/lib/types";

/** A row with no office date is dropped once its latest date is this old. */
const UNSCHEDULED_STALE_DAYS = 120;
export const SHIPMENT_STEP_COUNT = 4;

export function getBangkokToday(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" }).format(now);
}

function shiftDate(isoDate: string, days: number) {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Many rows have no vessel yet, so the shipment name stands in for it. */
export function getShipmentLabel(shipment: IncomingShipment) {
  return shipment.vesselName || shipment.shipmentName;
}

export function getShipmentDates(shipment: IncomingShipment) {
  return [
    shipment.containerClosedDate,
    shipment.departureDate,
    shipment.arrivalBangkokDate,
    shipment.officeArrivalDate,
  ];
}

/**
 * Returns the furthest step reached, or -1 before the container closes. Sheet
 * dates can be out of order, so the latest step that has passed wins.
 */
export function getShipmentStep(shipment: IncomingShipment, today: string) {
  const dates = getShipmentDates(shipment);
  for (let step = dates.length - 1; step >= 0; step -= 1) {
    const date = dates[step];
    if (date && date <= today) return step;
  }
  return -1;
}

function isActiveShipment(shipment: IncomingShipment, today: string) {
  if (shipment.officeArrivalDate) return shipment.officeArrivalDate >= today;
  const latest = getShipmentDates(shipment).filter(Boolean).sort().pop();
  return Boolean(latest && latest >= shiftDate(today, -UNSCHEDULED_STALE_DAYS));
}

/**
 * Groups rows by SKU, keeping shipments still on the way. One shipment spans
 * several sheet rows, so identical rows collapse. The soonest arrival is first.
 */
export function groupIncomingShipments(rows: Record<string, unknown>[], today: string) {
  const byCode = new Map<string, Map<string, IncomingShipment>>();
  for (const row of rows) {
    const code = String(row.good_code || "");
    if (!code) continue;
    const shipment: IncomingShipment = {
      vesselName: String(row.vessel_name || ""),
      shipmentName: String(row.shipment_name || ""),
      containerClosedDate: (row.container_closed_date as string | null) ?? null,
      departureDate: (row.departure_date as string | null) ?? null,
      arrivalBangkokDate: (row.arrival_bangkok_date as string | null) ?? null,
      officeArrivalDate: (row.office_arrival_date as string | null) ?? null,
    };
    if (!isActiveShipment(shipment, today)) continue;

    const shipments = byCode.get(code) ?? new Map<string, IncomingShipment>();
    shipments.set(JSON.stringify(shipment), shipment);
    byCode.set(code, shipments);
  }

  const sorted = new Map<string, IncomingShipment[]>();
  for (const [code, shipments] of byCode) {
    sorted.set(
      code,
      Array.from(shipments.values()).sort((a, b) =>
        (a.officeArrivalDate ?? "9999").localeCompare(b.officeArrivalDate ?? "9999")
      )
    );
  }
  return sorted;
}
