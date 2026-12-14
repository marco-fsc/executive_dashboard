"use client";

import { useEffect, useRef, useState } from "react";
import { DATE_RANGE_OPTIONS, describeDateFilter, resolveExecutiveDateFilter } from "@/lib/date-filter";
import type { DateRangeKey } from "@/lib/date-filter";

interface DashboardFiltersProps {
  programList: string[];
  selectedPrograms: string[];
  /** Set for roles restricted to a single program; hides the program picker. */
  lockedProgram?: string | null;
  range: DateRangeKey;
  startDate?: string | null;
  endDate?: string | null;
  /** Server-resolved "today" so the preset preview matches the applied filter. */
  today: string;
}

export function DashboardFilters({
  programList,
  selectedPrograms,
  lockedProgram,
  range,
  startDate,
  endDate,
  today,
}: DashboardFiltersProps) {
  const [programs, setPrograms] = useState(selectedPrograms);
  const [rangeKey, setRangeKey] = useState<DateRangeKey>(range);
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!pickerOpen) return;
    const onMouseDown = (event: MouseEvent) => {
      if (!pickerRef.current?.contains(event.target as Node)) setPickerOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPickerOpen(false);
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [pickerOpen]);

  const toggleProgram = (program: string) => {
    setPrograms((prev) => (prev.includes(program) ? prev.filter((p) => p !== program) : [...prev, program]));
  };

  const programLabel =
    programs.length === 0 ? "All Programs" : programs.length === 1 ? programs[0] : `${programs.length} programs`;
  const hasAppliedFilters = selectedPrograms.length > 0 || range !== "all";

  return (
    <form method="get" className="card filter-form" style={{ display: "flex", gap: 12, alignItems: "end", flexWrap: "wrap" }}>
      {lockedProgram ? (
        <div>
          <span style={{ fontSize: 13, color: "var(--color-muted)" }}>Program</span>
          <div style={{ marginTop: 4, fontWeight: 600 }}>{lockedProgram}</div>
        </div>
      ) : (
        <div className="multi-select" ref={pickerRef}>
          <label id="program-filter-label">Programs</label>
          <button
            type="button"
            className="multi-select-toggle"
            aria-expanded={pickerOpen}
            aria-labelledby="program-filter-label program-filter-value"
            onClick={() => setPickerOpen((open) => !open)}
          >
            <span id="program-filter-value">{programLabel}</span>
            <span aria-hidden="true">▾</span>
          </button>
          {/* Kept mounted while closed so the checked programs still submit with the form. */}
          <div className="multi-select-panel" style={{ display: pickerOpen ? "block" : "none" }}>
            <label>
              <input type="checkbox" checked={programs.length === 0} onChange={() => setPrograms([])} />
              All Programs
            </label>
            {programList.map((program) => (
              <label key={program}>
                <input
                  type="checkbox"
                  name="program"
                  value={program}
                  checked={programs.includes(program)}
                  onChange={() => toggleProgram(program)}
                />
                {program}
              </label>
            ))}
          </div>
        </div>
      )}

      <label>
        Date range
        <select
          name="range"
          value={rangeKey}
          onChange={(event) => setRangeKey(event.target.value as DateRangeKey)}
          style={{ display: "block", marginTop: 6 }}
        >
          {DATE_RANGE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>

      {rangeKey === "custom" ? (
        <>
          <label>
            Start date
            <input type="date" name="startDate" defaultValue={startDate ?? ""} style={{ display: "block", marginTop: 6 }} />
          </label>
          <label>
            End date
            <input type="date" name="endDate" defaultValue={endDate ?? ""} style={{ display: "block", marginTop: 6 }} />
          </label>
        </>
      ) : rangeKey !== "all" ? (
        <span style={{ fontSize: 13, color: "var(--color-muted)", paddingBottom: 10 }}>
          {describeDateFilter(resolveExecutiveDateFilter({ range: rangeKey }, today))}
        </span>
      ) : null}

      <button type="submit">Apply</button>
      {hasAppliedFilters ? <a href="/dashboard" style={{ marginLeft: "auto" }}>Reset</a> : <span style={{ marginLeft: "auto" }} />}
    </form>
  );
}
