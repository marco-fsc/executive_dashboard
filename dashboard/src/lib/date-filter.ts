import type { ISODateString } from "@/lib/dataset";

export interface DateFilterSpec {
  startDate?: ISODateString | null;
  endDate?: ISODateString | null;
}

export const DATE_RANGE_OPTIONS = [
  { value: "all", label: "All time" },
  { value: "this_month", label: "This month" },
  { value: "last_month", label: "Last month" },
  { value: "3m", label: "Past 3 months" },
  { value: "6m", label: "Past 6 months" },
  { value: "12m", label: "Past 12 months" },
  { value: "ytd", label: "Year to date" },
  { value: "custom", label: "Custom range…" },
] as const;

export type DateRangeKey = (typeof DATE_RANGE_OPTIONS)[number]["value"];

export interface ResolvedDateFilter extends DateFilterSpec {
  range: DateRangeKey;
}

const ROLLING_MONTHS: Partial<Record<DateRangeKey, number>> = { "3m": 3, "6m": 6, "12m": 12 };
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function toISO(year: number, month: number, day: number): ISODateString {
  // Date.UTC normalises month overflow/underflow, e.g. month 0 is December of the prior year.
  return new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
}

function splitISO(iso: ISODateString): [number, number, number] {
  const [year, month, day] = iso.split("-").map(Number);
  return [year, month, day];
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function monthsBefore(iso: ISODateString, months: number): ISODateString {
  const [year, month, day] = splitISO(iso);
  const first = splitISO(toISO(year, month - months, 1));
  return toISO(first[0], first[1], Math.min(day, daysInMonth(first[0], first[1])));
}

/** Today's calendar date for the organisation, independent of the server's timezone. */
export function todayInPacific(now: Date = new Date()): ISODateString {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function normalizeDateInput(value: string | null | undefined): ISODateString | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  // Date-only values keep their calendar date regardless of server timezone.
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateOnly) {
    const normalized = toISO(Number(dateOnly[1]), Number(dateOnly[2]), Number(dateOnly[3]));
    return normalized === trimmed ? normalized : null;
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return toISO(parsed.getFullYear(), parsed.getMonth() + 1, parsed.getDate());
}

function isDateRangeKey(value: string | null | undefined): value is DateRangeKey {
  return DATE_RANGE_OPTIONS.some((option) => option.value === value);
}

/**
 * Resolves a predefined range (relative to `today`) or a custom start/end pair
 * into inclusive ISO dates. Explicit dates without a range are a custom range.
 */
export function resolveExecutiveDateFilter(
  input: {
    range?: string | null;
    startDate?: string | null;
    endDate?: string | null;
  },
  today: ISODateString = todayInPacific()
): ResolvedDateFilter {
  const range = isDateRangeKey(input.range) ? input.range : null;
  const [year, month] = splitISO(today);

  if (range === "all") return { range, startDate: null, endDate: null };
  if (range === "this_month") return { range, startDate: toISO(year, month, 1), endDate: today };
  if (range === "last_month") return { range, startDate: toISO(year, month - 1, 1), endDate: toISO(year, month, 0) };
  if (range === "ytd") return { range, startDate: toISO(year, 1, 1), endDate: today };
  const rollingMonths = range ? ROLLING_MONTHS[range] : undefined;
  if (range && rollingMonths) return { range, startDate: monthsBefore(today, rollingMonths), endDate: today };

  let startDate = normalizeDateInput(input.startDate);
  let endDate = normalizeDateInput(input.endDate);
  if (startDate && endDate && startDate > endDate) [startDate, endDate] = [endDate, startDate];

  return {
    range: range === "custom" || startDate || endDate ? "custom" : "all",
    startDate,
    endDate,
  };
}

function formatISODate(iso: ISODateString): string {
  const [year, month, day] = splitISO(iso);
  return `${MONTH_NAMES[month - 1]} ${day}, ${year}`;
}

export function describeDateFilter(filter: DateFilterSpec): string {
  if (filter.startDate && filter.endDate) return `${formatISODate(filter.startDate)} – ${formatISODate(filter.endDate)}`;
  if (filter.startDate) return `From ${formatISODate(filter.startDate)}`;
  if (filter.endDate) return `Through ${formatISODate(filter.endDate)}`;
  return "All time";
}