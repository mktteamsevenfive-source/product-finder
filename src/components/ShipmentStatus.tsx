"use client";

import React from "react";
import { Plane, Ship } from "lucide-react";
import { IncomingShipment } from "@/lib/types";
import { MessageKey, useI18n } from "@/lib/i18n";
import {
  getBangkokToday,
  getShipmentDates,
  getShipmentLabel,
  getShipmentStep,
  SHIPMENT_STEP_COUNT,
} from "@/lib/incoming-shipments";

const STEP_LABELS: MessageKey[] = [
  "shipment.stepClosed",
  "shipment.stepDeparted",
  "shipment.stepBangkok",
  "shipment.stepOffice",
];

// Indexed by getShipmentStep() + 1.
const STATUS_LABELS: MessageKey[] = [
  "shipment.statusPreparing",
  "shipment.statusClosed",
  "shipment.statusDeparted",
  "shipment.statusBangkok",
  "shipment.statusOffice",
];

function useShipmentDisplay() {
  const { t, lang } = useI18n();
  const today = getBangkokToday();
  const formatDate = (isoDate: string) =>
    new Date(`${isoDate}T00:00:00Z`).toLocaleDateString(lang === "th" ? "th-TH" : "en-GB", {
      day: "numeric",
      month: "short",
      year: "2-digit",
      timeZone: "UTC",
    });
  return { t, today, formatDate };
}

function TransportIcon({ label, className }: { label: string; className: string }) {
  const Icon = /^flight/i.test(label) ? Plane : Ship;
  return <Icon className={className} aria-hidden="true" />;
}

function StepBar({ step, label }: { step: number; label: string }) {
  return (
    <div className="grid grid-cols-4 gap-1" role="img" aria-label={label}>
      {Array.from({ length: SHIPMENT_STEP_COUNT }, (_, index) => (
        <span
          key={index}
          className={`h-1 rounded-full ${index <= step ? "bg-info" : "bg-info/20"}`}
        />
      ))}
    </div>
  );
}

/** One glance on a product card: where the next shipment is and when it lands. */
export function ShipmentSummary({ shipments }: { shipments: IncomingShipment[] }) {
  const { t, today, formatDate } = useShipmentDisplay();
  const [next, ...later] = shipments;
  if (!next) return null;

  const step = getShipmentStep(next, today);
  const status = t(STATUS_LABELS[step + 1]);
  const label = getShipmentLabel(next);

  return (
    <div
      className="mt-2 rounded-[10px] border border-info-line bg-info-soft px-2.5 py-2"
      title={label || t("shipment.vesselPending")}
    >
      <div className="flex items-center justify-between gap-2 text-[10px] font-bold text-info">
        <span className="flex min-w-0 items-center gap-1">
          <TransportIcon label={label} className="h-3 w-3 shrink-0" />
          <span className="truncate">{status}</span>
        </span>
        <span className="shrink-0 whitespace-nowrap">
          {next.officeArrivalDate
            ? t("shipment.eta", { date: formatDate(next.officeArrivalDate) })
            : t("shipment.etaUnknown")}
        </span>
      </div>
      <div className="mt-1.5">
        <StepBar step={step} label={status} />
      </div>
      {later.length > 0 && (
        <div className="mt-1 text-right text-[10px] font-semibold text-info/80">
          {t("shipment.more", { count: later.length })}
        </div>
      )}
    </div>
  );
}

/** Every shipment on the way, with all four dates, for the product modal. */
export function ShipmentTimeline({ shipments }: { shipments: IncomingShipment[] }) {
  const { t, today, formatDate } = useShipmentDisplay();
  if (!shipments.length) return null;

  return (
    <div className="mt-3">
      <div className="text-xs font-bold text-heading mb-1.5">
        {t("shipment.heading", { count: shipments.length })}
      </div>
      <div className="flex flex-col gap-2">
        {shipments.map((shipment, index) => {
          const step = getShipmentStep(shipment, today);
          const dates = getShipmentDates(shipment);
          const label = getShipmentLabel(shipment);
          return (
            <div key={index} className="rounded-[12px] border border-info-line bg-info-soft p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5 text-sm font-bold text-ink">
                  <TransportIcon label={label} className="h-3.5 w-3.5 shrink-0 text-info" />
                  <span className="break-words">
                    {label || t("shipment.vesselPending")}
                  </span>
                </div>
                <span className="rounded-full border border-info-line bg-surface px-2 py-0.5 text-xs font-bold text-info">
                  {t(STATUS_LABELS[step + 1])}
                </span>
              </div>

              <ol className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-4">
                {STEP_LABELS.map((label, stepIndex) => {
                  const date = dates[stepIndex];
                  const reached = stepIndex <= step;
                  return (
                    <li key={label} className="min-w-0">
                      <div className={`mb-1 h-1 rounded-full ${reached ? "bg-info" : "bg-info/20"}`} />
                      <div className={`text-xs font-semibold ${reached ? "text-info" : "text-muted"}`}>
                        {t(label)}
                      </div>
                      <div className={`text-sm font-bold ${date ? "text-ink" : "text-muted/70"}`}>
                        {date ? formatDate(date) : "-"}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>
          );
        })}
      </div>
      <p className="mt-1.5 text-xs text-muted">{t("shipment.estimateNote")}</p>
    </div>
  );
}
