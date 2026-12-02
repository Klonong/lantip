"use client";

import dynamic from "next/dynamic";
import type { CompetitorBenchmarkCardProps } from "./CompetitorBenchmarkCard";

const DynamicCompetitorBenchmarkCard = dynamic(
  () => import("./CompetitorBenchmarkCard").then((mod) => mod.CompetitorBenchmarkCard),
  {
    ssr: false,
    loading: () => (
      <div
        role="status"
        aria-label="Memuat Competitor Benchmark"
        className="mt-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs animate-pulse"
      >
        <div className="h-4 w-64 rounded bg-slate-200" />
        <div className="mt-2 h-3 w-96 max-w-full rounded bg-slate-100" />
        <div className="mt-4 h-60 w-full rounded-lg bg-slate-100/80" />
      </div>
    ),
  }
);

export function CompetitorBenchmarkCardLazy(props: CompetitorBenchmarkCardProps) {
  return <DynamicCompetitorBenchmarkCard {...props} />;
}
