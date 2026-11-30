"use client";

import dynamic from "next/dynamic";
import type { SwpChartSpec } from "@/lib/types";

interface SwpChartCardLazyProps {
  spec: SwpChartSpec;
  compact?: boolean;
}

const DynamicSwpChartCard = dynamic(
  () => import("./SwpChartCard").then((mod) => mod.SwpChartCard),
  {
    ssr: false,
    loading: () => (
      <div
        role="status"
        aria-label="Memuat visualisasi SWP"
        className="mt-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs animate-pulse"
      >
        <div className="h-4 w-56 rounded bg-slate-200" />
        <div className="mt-2 h-3 w-80 max-w-full rounded bg-slate-100" />
        <div className="mt-4 h-56 w-full rounded-lg bg-slate-100/80" />
        <div className="mt-3 h-3 w-64 rounded bg-slate-100" />
      </div>
    ),
  }
);

export function SwpChartCardLazy({ spec, compact }: SwpChartCardLazyProps) {
  return <DynamicSwpChartCard spec={spec} compact={compact} />;
}
