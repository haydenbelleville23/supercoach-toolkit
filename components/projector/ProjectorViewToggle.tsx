"use client";

import type { ProjectorView } from "@/lib/projector/comparison";

const OPTIONS: { value: ProjectorView; label: string }[] = [
  { value: "season", label: "Season projection" },
  { value: "comparison", label: "Comparison" },
];

/** "Season projection" | "Comparison": the heading of the Projector's table. */
export default function ProjectorViewToggle({
  value,
  onChange,
}: {
  value: ProjectorView;
  onChange: (view: ProjectorView) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Projector view"
      className="flex h-9 shrink-0 items-center gap-0.5 rounded-lg border border-slate-700 bg-slate-950 p-0.5"
    >
      {OPTIONS.map((option) => {
        const selected = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(option.value)}
            className={`h-full rounded-md px-2.5 text-xs font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
              selected ? "bg-violet-500 text-white" : "text-slate-300 hover:bg-slate-800 hover:text-white"
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
