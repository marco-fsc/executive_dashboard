import Papa from "papaparse";
import { Readable } from "node:stream";

import type { Dataset, Enrollment, ISODateString, ServiceEvent } from "@/lib/dataset";

const SUBSTANCE_USE_COLS = new Set([
  "Drug use disorder",
  "Alcohol use disorder",
  "Both alcohol and drug use disorders",
]);

// Services saved without an attendance date count from this date onward, dated by their start date.
const SERVICE_START_FALLBACK_FROM = "2026-09-01";

function toISODate(value: unknown, field: string): ISODateString | "" {
  if (typeof value !== "string" || value.trim() === "") return "";
  const text = value.trim();
  const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(text);
  // Date-only CSV values must not shift to the previous day in local time.
  const d = new Date(isDateOnly ? `${text}T00:00:00` : text);
  if (Number.isNaN(d.getTime())) {
    throw new Error(`Invalid CSV date in ${field}: ${text}`);
  }
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const normalized = `${yyyy}-${mm}-${dd}`;
  if (isDateOnly && normalized !== text) {
    throw new Error(`Invalid CSV date in ${field}: ${text}`);
  }
  return normalized;
}

function daysBetween(fromISO: string, toISO: string): number {
  const from = new Date(fromISO);
  const to = new Date(toISO);
  const ms = to.getTime() - from.getTime();
  return Math.floor(ms / (1000 * 60 * 60 * 24));
}

function parseCashIncome(row: Record<string, unknown>): number | null {
  const raw =
    (row["Total Cash Income.1"] ?? row["Total Cash Income"]) as unknown;
  if (raw === undefined || raw === null) return null;
  const s = String(raw).replace(/[$,]/g, "").trim();
  if (s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function cleanRowKeys(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    const key = String(k ?? "").trim();
    if (!key || key.startsWith("Unnamed")) continue;
    out[key] = v;
  }
  return out;
}

export function buildDatasetFromRawCsv(csvText: string, sourceFilename?: string): Dataset {
  const builder = datasetBuilder(sourceFilename);
  Papa.parse<Record<string, unknown>>(csvText, builder.config);
  return builder.finish();
}

export async function buildDatasetFromCsvStream(stream: ReadableStream<Uint8Array>, sourceFilename: string) {
  const builder = datasetBuilder(sourceFilename);
  // Decode across byte boundaries and give Papa enough input to detect the CSV dialect.
  async function* chunks() {
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    let text = "";
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        text += decoder.decode(value, { stream: true });
        if (text.length >= 65536) {
          yield text;
          text = "";
        }
      }
      yield text + decoder.decode();
    } finally {
      await reader.cancel();
      reader.releaseLock();
    }
  }
  const input = Readable.from(chunks());
  try {
    await new Promise<void>((resolve, reject) => {
      Papa.parse<Record<string, unknown>>(input, {
        ...builder.config,
        complete: () => resolve(),
        error: reject,
      });
    });
    return builder.finish();
  } finally {
    input.destroy();
  }
}

function datasetBuilder(sourceFilename?: string) {
  let rawRows = 0;
  const services: ServiceEvent[] = [];

  type TmpEnrollment = Enrollment & {
    _snapshotSvcDate?: ISODateString;
  };

  const enrollmentsByKey = new Map<string, TmpEnrollment>();
const ATTEMPTED_ENGAGEMENT = "Attempted Engagement";
const APPOINTMENT_REMINDER = "Appointment Reminders";

type SvcAgg = {
  realCount: number;
  attemptedCount: number;
  reminderCount: number;
  lastDate: ISODateString | "";     // last real-or-reminder date (for "last contact")
  lastRealDate: ISODateString | ""; // last real service date
};

  const svcAggByKey = new Map<string, SvcAgg>();

  // Aggregate one chunk at a time instead of retaining two copies of every parsed row.
  const config = {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h: string) => h.trim(),
    chunkSize: 1024 * 1024,
    chunk({ data, errors, meta }: Papa.ParseResult<Record<string, unknown>>) {
      if (errors.length) throw new Error(`CSV parse error: ${errors[0].message}`);
      const fields = meta.fields ?? [];
      const perServiceStartField = ["Start Start Date", "Start Date Date"].find((field) => fields.includes(field));
      const serviceStartDateField =
        perServiceStartField ?? (fields.includes("Last Start Date") ? "Last Start Date" : undefined);
      rawRows += data.length;
      for (const row of data) addRow(cleanRowKeys(row), perServiceStartField, serviceStartDateField);
    },
  };
  return { config, finish: () => finishDataset(enrollmentsByKey, svcAggByKey, services, rawRows, sourceFilename) };

  function addRow(raw: Record<string, unknown>, perServiceStartField?: string, serviceStartDateField?: string) {
    const program = String(raw["Name"] ?? "").trim();
    const start = toISODate(raw["Project Start Date"], "Project Start Date");
    if (!program || !start) return;

    const uidHash = String(raw["Unique Identifier"] ?? "").trim();
    const key = `${uidHash}|${program}|${start}`;

    const enrollmentExit = toISODate(raw["Enrollment Exit Date"], "Enrollment Exit Date");
    const projectExit = toISODate(raw["Project Exit Date"], "Project Exit Date");
    const exit = enrollmentExit || projectExit;
    const hasAttendanceColumn =
      Object.hasOwn(raw, "Service Attendance Date") || Object.hasOwn(raw, "Last Attendance Date");
    const attendanceDate =
      toISODate(raw["Service Attendance Date"], "Service Attendance Date") ||
      toISODate(raw["Last Attendance Date"], "Last Attendance Date");
    const serviceStartDate = !attendanceDate && serviceStartDateField
      ? toISODate(raw[serviceStartDateField], serviceStartDateField)
      : "";
    const useServiceStartFallback = serviceStartDate >= SERVICE_START_FALLBACK_FROM;
    const svcDate =
      attendanceDate ||
      (useServiceStartFallback ? serviceStartDate : "") ||
      (!hasAttendanceColumn && !perServiceStartField
        ? toISODate(raw["Last Start Date"], "Last Start Date")
        : "");
    const isServiceInEnrollment = Boolean(
      svcDate && svcDate >= start && (!exit || svcDate <= exit)
    );

    const svcItem = String(raw["Service Item Name"] ?? "").trim();
    const countRaw = raw["Count"];
    const count = Number.isFinite(Number(countRaw)) ? Number(countRaw) : 1;

    if (isServiceInEnrollment && svcItem) {
      services.push({
        uid: uidHash,
        Name: program,
        "Project Start Date": start,
        "Service Item Name": svcItem,
        "Service Attendance Date": svcDate,
        Count: count,
      });
    }

    const isAttempted = svcItem.toLowerCase() === ATTEMPTED_ENGAGEMENT.toLowerCase();
    const isReminder = svcItem.toLowerCase() === APPOINTMENT_REMINDER.toLowerCase();

    const agg = svcAggByKey.get(key) ?? { realCount: 0, attemptedCount: 0, reminderCount: 0, lastDate: "", lastRealDate: "" };

    if (svcItem && (isServiceInEnrollment || (!svcDate && isAttempted))) {
      if (isAttempted) {
        agg.attemptedCount += 1;
        // Attempted engagements do not update contact dates.
      } else if (isReminder) {
        agg.reminderCount += 1;
        if (!agg.lastDate || svcDate > agg.lastDate) agg.lastDate = svcDate;
      } else {
        agg.realCount += 1;
        if (!agg.lastDate || svcDate > agg.lastDate) agg.lastDate = svcDate;
        if (!agg.lastRealDate || svcDate > agg.lastRealDate) agg.lastRealDate = svcDate;
      }
    }

    svcAggByKey.set(key, agg);

    const snapshotSvcDate = isServiceInEnrollment && svcItem ? svcDate : "";
    const snapshot = enrollmentsByKey.get(key);
    const shouldReplaceSnapshot =
      !snapshot ||
      (snapshotSvcDate && (!snapshot._snapshotSvcDate || snapshotSvcDate > snapshot._snapshotSvcDate));

    if (shouldReplaceSnapshot) {
      const daysInProject = Number(raw["Days in Project"]);
      enrollmentsByKey.set(key, {
        uid: uidHash,
        Name: program,
        "Project Start Date": start,
        "Enrollment Exit Date": enrollmentExit || undefined,
        "Project Exit Date": projectExit || undefined,
        "Active in Project": String(raw["Active in Project"] ?? ""),
        "Assigned Staff":
          String(raw["Assigned Staff"] ?? "").trim() ||
          String(raw["Assigned Staff Name"] ?? "").trim() ||
          undefined,
        "Destination Category": String(raw["Destination Category"] ?? "") || undefined,
        Destination: String(raw["Destination"] ?? "") || undefined,
        "Days in Project": Number.isFinite(daysInProject) ? daysInProject : undefined,
        "Mental Health": String(raw["Mental Health"] ?? "") || undefined,
        "Chronic Health": String(raw["Chronic Health"] ?? "") || undefined,
        Developmental: String(raw["Developmental"] ?? "") || undefined,
        Physical: String(raw["Physical"] ?? "") || undefined,
        "Substance Use Disorder": String(raw["Substance Use Disorder"] ?? "") || undefined,
        "General Health Status": String(raw["General Health Status"] ?? "") || undefined,
        "Cash Income Amount": parseCashIncome(raw),
        Medicare: String(raw["Medicare"] ?? "") || undefined,
        "Hours Worked Last Week": raw["Hours Worked Last Week"] != null && String(raw["Hours Worked Last Week"]).trim() !== "" ? String(raw["Hours Worked Last Week"]).trim() : undefined,
        "Employment Seeking": String(raw["Employment Seeking"] ?? "") || undefined,
        "Employment Tenure": String(raw["Employment Tenure"] ?? "") || undefined,
        _snapshotSvcDate: snapshotSvcDate || undefined,
      });
    }
  }

}

function finishDataset(
  enrollmentsByKey: Map<string, Enrollment>,
  svcAggByKey: Map<string, { realCount: number; attemptedCount: number; reminderCount: number; lastDate: string; lastRealDate: string }>,
  services: ServiceEvent[], rawRows: number, sourceFilename?: string
): Dataset {
  const today = new Date();
  const todayISO = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

  const enrollments: Enrollment[] = [];
  for (const [key, e] of enrollmentsByKey.entries()) {
    const agg = svcAggByKey.get(key);
    const lastDate = agg?.lastDate || "";
    const lastRealDate = agg?.lastRealDate || "";
    const realCount = agg?.realCount ?? 0;
    const attemptedCount = agg?.attemptedCount ?? 0;
    const reminderCount = agg?.reminderCount ?? 0;

    const daysSince = lastDate ? daysBetween(lastDate, todayISO) : null;
    const daysSinceReal = lastRealDate ? daysBetween(lastRealDate, todayISO) : null;

    const hasSubstance = SUBSTANCE_USE_COLS.has(String(e["Substance Use Disorder"] ?? ""));

    const riskMental = String(e["Mental Health"] ?? "").toLowerCase() === "yes";
    const riskChronic = String(e["Chronic Health"] ?? "").toLowerCase() === "yes";
    const riskDev = String(e.Developmental ?? "").toLowerCase() === "yes";
    const riskPoorHealth = String(e["General Health Status"] ?? "").toLowerCase() === "poor";
    // Risk is based on real services only — appointment reminders are not full service
    const riskNoServices = realCount === 0;
    // No recent contact counts any dated contact (real or reminder)
    const riskNoRecent = daysSince === null || daysSince > 21;
    const riskLongStay = (e["Days in Project"] ?? 0) >= 60 && String(e["Active in Project"]) === "Yes";

    const riskScore =
      (riskMental ? 1 : 0) +
      (hasSubstance ? 1 : 0) +
      (riskChronic ? 1 : 0) +
      (riskDev ? 1 : 0) +
      (riskPoorHealth ? 1 : 0) +
      (riskNoServices ? 1 : 0) +
      (riskNoRecent ? 1 : 0) +
      (riskLongStay ? 1 : 0);

    const riskLevel = riskScore <= 1 ? "Low" : riskScore <= 3 ? "Medium" : "High";

    const cleaned: Enrollment = { ...e };
    delete (cleaned as unknown as { _snapshotSvcDate?: unknown })._snapshotSvcDate;

    cleaned.last_service_date = lastDate || undefined;
    cleaned.last_real_service_date = lastRealDate || undefined;
    cleaned.service_count = realCount;
    cleaned.attempted_engagement_count = attemptedCount;
    cleaned.appointment_reminder_count = reminderCount;
    cleaned["Days Since Last Service"] = daysSince;
    cleaned["Days Since Last Real Service"] = daysSinceReal;
    cleaned["Risk Score"] = riskScore;
    cleaned["Risk Level"] = riskLevel;

    enrollments.push(cleaned);
  }

  return {
    version: 1,
    meta: {
      uploadedAt: new Date().toISOString(),
      sourceFilename,
      rawRows,
    },
    enrollments,
    services,
  };
}
