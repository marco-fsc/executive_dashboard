import assert from "node:assert/strict";
import { test } from "node:test";
import type { Dataset, Enrollment } from "./dataset";
import { resolveExecutiveDateFilter, todayInPacific } from "./date-filter";
import { executiveOutcomeKpis, programSummary, serviceCounts } from "./metrics";

function range(key: string, today: string) {
  const { startDate, endDate } = resolveExecutiveDateFilter({ range: key }, today);
  return [startDate, endDate];
}

test("last month is the previous full calendar month, across year and leap-day boundaries", () => {
  assert.deepEqual(range("last_month", "2026-12-14"), ["2026-11-01", "2026-11-30"]);
  assert.deepEqual(range("last_month", "2027-01-15"), ["2026-12-01", "2026-12-31"]);
  assert.deepEqual(range("last_month", "2028-03-31"), ["2028-02-01", "2028-02-29"]);
});

test("rolling ranges end today and clamp the start to the end of shorter months", () => {
  assert.deepEqual(range("3m", "2026-12-14"), ["2026-09-14", "2026-12-14"]);
  assert.deepEqual(range("6m", "2026-08-31"), ["2026-02-28", "2026-08-31"]);
  assert.deepEqual(range("12m", "2028-02-29"), ["2027-02-28", "2028-02-29"]);
  assert.deepEqual(range("6m", "2027-03-15"), ["2026-09-15", "2027-03-15"]);
});

test("month-to-date, year-to-date and all-time ranges", () => {
  assert.deepEqual(range("this_month", "2026-12-14"), ["2026-12-01", "2026-12-14"]);
  assert.deepEqual(range("ytd", "2026-12-14"), ["2026-01-01", "2026-12-14"]);
  assert.deepEqual(range("all", "2026-12-14"), [null, null]);
});

test("a predefined range overrides stale custom dates left in the URL", () => {
  const filter = resolveExecutiveDateFilter(
    { range: "last_month", startDate: "2025-01-01", endDate: "2025-01-31" },
    "2026-12-14"
  );
  assert.deepEqual(filter, { range: "last_month", startDate: "2026-11-01", endDate: "2026-11-30" });
});

test("explicit dates without a range are a custom range and keep their calendar date", () => {
  assert.deepEqual(resolveExecutiveDateFilter({ startDate: "2026-11-01", endDate: "2026-11-30" }), {
    range: "custom",
    startDate: "2026-11-01",
    endDate: "2026-11-30",
  });
  assert.deepEqual(resolveExecutiveDateFilter({ range: "custom", startDate: "2026-11-01" }), {
    range: "custom",
    startDate: "2026-11-01",
    endDate: null,
  });
});

test("custom ranges swap reversed dates and drop invalid ones", () => {
  assert.deepEqual(resolveExecutiveDateFilter({ range: "custom", startDate: "2026-11-30", endDate: "2026-11-01" }), {
    range: "custom",
    startDate: "2026-11-01",
    endDate: "2026-11-30",
  });
  assert.deepEqual(resolveExecutiveDateFilter({ startDate: "2026-02-30", endDate: "not-a-date" }), {
    range: "all",
    startDate: null,
    endDate: null,
  });
  assert.equal(resolveExecutiveDateFilter({ range: "bogus" }).range, "all");
});

test("today is the Pacific calendar date even when the server clock is already on the next UTC day", () => {
  assert.equal(todayInPacific(new Date("2027-01-01T05:00:00Z")), "2026-12-31");
  assert.equal(todayInPacific(new Date("2027-01-01T08:00:00Z")), "2027-01-01");
});

function exited(uid: string, program: string, exitDate: string): Enrollment {
  return {
    uid,
    Name: program,
    "Project Start Date": "2026-01-01",
    "Project Exit Date": exitDate,
    "Active in Project": "No",
    "Destination Category": "Permanent Housing Situations",
    Destination: "Rental by client",
  };
}

const dataset: Dataset = {
  version: 1,
  meta: { uploadedAt: "2026-12-14T00:00:00Z", rawRows: 0 },
  enrollments: [
    exited("a", "DHSH-FSC: North A Street Campus - ES", "2026-10-31"),
    exited("b", "DHSH-FSC: North A Street Campus - ES", "2026-11-01"),
    exited("c", "FSC: Roseville Road South Campus - ES", "2026-11-30"),
    exited("d", "FSC: Roseville Road South Campus - ES", "2026-12-01"),
    exited("e", "CITY-FSC: Emergency Bridge Housing at The Grove - ES", "2026-11-15"),
  ],
  services: ["2026-10-31", "2026-11-01", "2026-11-30", "2026-12-01"].map((date) => ({
    uid: "c",
    Name: "FSC: Roseville Road South Campus - ES",
    "Project Start Date": "2026-01-01",
    "Service Item Name": "General Case Management",
    "Service Attendance Date": date,
    Count: 1,
  })),
};

test("date filters include both boundary days for exits and services", () => {
  const november = resolveExecutiveDateFilter({ range: "last_month" }, "2026-12-14");
  assert.equal(executiveOutcomeKpis(dataset, null, november).total_exit_clients, 3);
  const [caseManagement] = serviceCounts(dataset, { items: ["General Case Management"], dateFilter: november });
  assert.equal(caseManagement.count, 2);
});

test("several selected programs are combined, and an empty selection means all programs", () => {
  const november = resolveExecutiveDateFilter({ range: "last_month" }, "2026-12-14");
  const selected = ["North A", "Roseville Road"];
  assert.equal(executiveOutcomeKpis(dataset, selected, november).total_exit_clients, 2);
  assert.deepEqual(programSummary(dataset, selected).map((row) => row.program).sort(), ["North A", "Roseville Road"]);
  assert.equal(executiveOutcomeKpis(dataset, [], null).total_exit_clients, 5);
  assert.equal(executiveOutcomeKpis(dataset, "Grove", null).total_exit_clients, 1);
});
