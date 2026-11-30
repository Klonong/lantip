"use client";

import React from "react";
import {
  AlertTriangle,
  BookOpenCheck,
  Building2,
  Calendar,
  ExternalLink,
  Globe2,
  ShieldAlert,
  Users,
} from "lucide-react";
import type { IndustryOutlookSpec } from "@/lib/types";

interface IndustryOutlookCardProps {
  spec: IndustryOutlookSpec;
}

export function IndustryOutlookCard({ spec }: IndustryOutlookCardProps) {
  const isVerified = spec.mode === "VERIFIED_CITED";

  return (
    <div className="mt-3 rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/80 px-4 py-3">
        <div className="flex items-center gap-2 min-w-0">
          <Globe2 className="h-4 w-4 text-blue-600 shrink-0" />
          <div>
            <h4 className="text-sm font-bold text-slate-900">
              Industry-to-Workforce Advisory — {spec.outlookIndustry}
            </h4>
            <p className="text-[11px] text-slate-500">
              Horizon: {spec.requestedHorizon} • {spec.mappedBusinessUnits.length} Business Unit terpetakan
            </p>
          </div>
        </div>

        <span
          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
            isVerified
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-amber-200 bg-amber-50 text-amber-800"
          }`}
        >
          {isVerified ? (
            <>
              <BookOpenCheck className="h-3.5 w-3.5" />
              Verified Sources ({spec.citations.length})
            </>
          ) : (
            <>
              <AlertTriangle className="h-3.5 w-3.5" />
              Scenario Layer (No Active Source)
            </>
          )}
        </span>
      </div>

      <div className="p-4 space-y-4">
        {/* Limitation alert if scenario-only */}
        {spec.sourceLimitationNotice && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/90 px-3 py-2.5 text-xs text-amber-950">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
            <span>{spec.sourceLimitationNotice}</span>
          </div>
        )}

        {/* Mapped Internal Business Unit Baselines */}
        {spec.mappedBusinessUnits.length > 0 && (
          <div>
            <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <Building2 className="h-3.5 w-3.5 text-blue-600" />
              Baseline Internal BU Terpetakan (FY2026 Simulasi Target)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {spec.mappedBusinessUnits.map((bu) => (
                <div
                  key={bu.buCode}
                  className="rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2 text-xs tabular-nums"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900">{bu.displayName}</span>
                    <span className="rounded bg-white border border-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                      {bu.buCode}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-600">
                    <span>
                      HC: <strong className="text-slate-900">{bu.hc2026?.toLocaleString("id-ID") ?? "-"}</strong>
                      {bu.hc3YrDelta !== null && (
                        <span className="text-slate-500">
                          {" "}
                          ({bu.hc3YrDelta >= 0 ? `+${bu.hc3YrDelta}` : bu.hc3YrDelta} vs 2024)
                        </span>
                      )}
                    </span>
                    <span>
                      Rev/HC: <strong className="text-blue-700">{bu.productivity2026Formatted}</strong>
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Macro Drivers (when verified) OR Qualitative Scenarios (when no verified source) */}
        {spec.macroDrivers && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Sinyal Makro &amp; Industri
              </div>
              <p className="text-slate-700">
                <strong className="text-slate-900">Permintaan:</strong> {spec.macroDrivers.demand}
              </p>
              <p className="text-slate-700">
                <strong className="text-slate-900">Harga / Margin:</strong>{" "}
                {spec.macroDrivers.pricingOrCommodity}
              </p>
              <p className="text-slate-700">
                <strong className="text-slate-900">Regulasi:</strong> {spec.macroDrivers.regulation}
              </p>
              <p className="text-slate-700">
                <strong className="text-slate-900">Teknologi:</strong> {spec.macroDrivers.technology}
              </p>
            </div>

            <div className="rounded-lg border border-blue-100 bg-blue-50/40 p-3 space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-blue-700">
                <Users className="h-3.5 w-3.5" />
                Lensa SWP &amp; Risiko Capability
              </div>
              <p className="text-slate-700">
                <strong className="text-slate-900">Kapasitas:</strong>{" "}
                {spec.swpWorkforceLens.capacity}
              </p>
              <p className="text-slate-700">
                <strong className="text-slate-900">Fixed vs. Variable:</strong>{" "}
                {spec.swpWorkforceLens.fixedVsVariable}
              </p>
              <p className="text-slate-700">
                <strong className="text-slate-900">Produktivitas:</strong>{" "}
                {spec.swpWorkforceLens.productivityLens}
              </p>
              <div className="pt-1">
                <strong className="text-slate-900">Risiko Capability Utama:</strong>
                <ul className="mt-1 list-disc pl-4 space-y-0.5 text-slate-700">
                  {spec.swpWorkforceLens.capabilityRisks.map((risk, idx) => (
                    <li key={idx}>{risk}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}

        {spec.scenarios && spec.scenarios.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
            {spec.scenarios.map((sc) => (
              <div key={sc.name} className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-1.5">
                <div className="font-bold text-slate-900">Skenario {sc.name}</div>
                <p className="text-slate-600">{sc.macroAssumption}</p>
                <p className="text-slate-700">
                  <strong>Workforce:</strong> {sc.workforceImplication}
                </p>
                <p className="text-blue-800">
                  <strong>Capability:</strong> {sc.capabilityFocus}
                </p>
              </div>
            ))}
          </div>
        )}

        {/* Verified Source Citations */}
        {spec.citations.length > 0 && (
          <div>
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Sumber Eksternal Terverifikasi (Approved Publishers)
            </div>
            <div className="space-y-2">
              {spec.citations.map((c) => (
                <div
                  key={c.sourceCode}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900">
                      {c.publisher} — {c.reportTitle}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3 w-3" />
                        Terbit: {c.publicationDate}
                      </span>
                      <span>•</span>
                      <span>Horizon: {c.outlookHorizon}</span>
                    </div>
                  </div>
                  <a
                    href={c.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-50 transition shrink-0"
                  >
                    <span>Buka Sumber</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Uncertainty & Governance Footer */}
      <div className="border-t border-slate-100 bg-slate-50/80 px-4 py-2.5 text-[11px] text-slate-600 space-y-1.5">
        <div>
          <strong className="text-slate-700">Ketidakpastian &amp; Asumsi:</strong>{" "}
          {spec.uncertaintyStatement}
        </div>
        <div className="flex items-start gap-1.5 text-amber-900 font-medium">
          <ShieldAlert className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-600" />
          <span>{spec.governanceDisclaimer}</span>
        </div>
      </div>
    </div>
  );
}
