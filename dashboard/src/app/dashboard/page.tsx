import { auth } from "@/auth";
import { redirect } from "next/navigation";
import { TopNav } from "@/app/_components/TopNav";
import { SignOutButton } from "@/app/_components/AuthButtons";
import { ExportSection } from "@/app/_components/ExportSection";
import { readCurrentDataset } from "@/lib/blob-dataset-store";
import { describeDateFilter, resolveExecutiveDateFilter, todayInPacific } from "@/lib/date-filter";
import { canonicalProgramName, executiveKpis, executiveOutcomeKpis, programList, programSummary, serviceCounts } from "@/lib/metrics";
import { readAcl, resolveRole, PAGE_ROLES } from "@/lib/acl";
import { DashboardFilters } from "./DashboardFilters";
import { ProgramSummaryTable } from "./ProgramSummaryTable";

type QueryValue = string | string[] | undefined;

function firstValue(value: QueryValue): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams?: Promise<{ program?: QueryValue; range?: QueryValue; startDate?: QueryValue; endDate?: QueryValue }>;
}) {
  const session = await auth();
  if (!session) {
    redirect("/api/auth/signin?callbackUrl=/dashboard");
  }

  const userEmail = session.user?.email ?? "";
  const acl = await readAcl();
  const userRole = resolveRole(userEmail, acl);
  if (!userRole || !PAGE_ROLES.dashboard.includes(userRole.role)) {
    redirect("/unauthorized");
  }

  const sp = await searchParams;
  const ds = await readCurrentDataset();
  const allPrograms = ds ? programList(ds) : [];

  // Directors/Supervisors are locked to their assigned program.
  const isLockedRole = userRole.role === "cm_supervisor" || userRole.role === "shelter_supervisor";
  const lockedProgram = isLockedRole && userRole.program ? userRole.program : null;
  const requestedPrograms = Array.from(new Set([sp?.program ?? []].flat().map(canonicalProgramName)))
    .filter((p) => allPrograms.includes(p));
  // Selecting every program is the same as not filtering.
  const programs = lockedProgram
    ? [lockedProgram]
    : requestedPrograms.length === allPrograms.length ? [] : requestedPrograms;

  const today = todayInPacific();
  const dateFilter = resolveExecutiveDateFilter(
    {
      range: firstValue(sp?.range),
      startDate: firstValue(sp?.startDate),
      endDate: firstValue(sp?.endDate),
    },
    today
  );

  const exportParams = new URLSearchParams();
  if (dateFilter.startDate) exportParams.set("startDate", dateFilter.startDate);
  if (dateFilter.endDate) exportParams.set("endDate", dateFilter.endDate);
  for (const p of programs) exportParams.append("program", p);

  return (
    <>
      <TopNav email={session.user?.email ?? null} role={userRole.role} />
      <main>
        <h1>Executive Dashboard</h1>

        {!ds ? (
          <div className="card">
            <p>No data uploaded yet. Go to <a href="/upload">Upload</a>.</p>
          </div>
        ) : (
          <>
            <ExportSection
              uploadedAt={ds.meta.uploadedAt}
              exportQuery={exportParams.toString()}
              programs={programs}
              programList={allPrograms}
              startDate={dateFilter.startDate}
              endDate={dateFilter.endDate}
            />

            <DashboardFilters
              programList={allPrograms}
              selectedPrograms={lockedProgram ? [] : programs}
              lockedProgram={lockedProgram}
              range={dateFilter.range}
              startDate={dateFilter.startDate}
              endDate={dateFilter.endDate}
              today={today}
            />

            <p style={{ margin: "10px 2px 0", fontSize: 13, color: "var(--color-muted)" }}>
              Exits and services: <strong>{describeDateFilter(dateFilter)}</strong>. Active-client figures are current as of the latest upload.
            </p>

            {(() => {
              const kpis = executiveKpis(ds, programs, dateFilter);
              const outcomes = executiveOutcomeKpis(ds, programs, dateFilter);
              const programRows = programSummary(ds, programs, dateFilter);
              const svc = serviceCounts(ds, { dateFilter, program: programs });

              return (
                <>
                  {/* ── Outcome hero cards ── */}
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 16, marginTop: 16 }}>
                    <div className="card" style={{ textAlign: "center", padding: "28px 20px" }}>
                      <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--color-muted, #666)", marginBottom: 8 }}>
                        Shelter Placements
                      </div>
                      <div style={{ fontSize: 64, fontWeight: 800, lineHeight: 1, color: "#1a7f4e" }}>
                        {outcomes.shelter_placements}
                      </div>
                    </div>

                    <div className="card" style={{ textAlign: "center", padding: "28px 20px" }}>
                      <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--color-muted, #666)", marginBottom: 8 }}>
                        Clients Housed on Exit
                      </div>
                      <div style={{ fontSize: 64, fontWeight: 800, lineHeight: 1, color: "#1a7f4e" }}>
                        {outcomes.housed_on_exit}
                      </div>
                    </div>

                    <div className="card" style={{ textAlign: "center", padding: "28px 20px" }}>
                      <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--color-muted, #666)", marginBottom: 8 }}>
                        Total Positive Outcomes
                      </div>
                      <div style={{ fontSize: 64, fontWeight: 800, lineHeight: 1, color: "#1a7f4e" }}>
                        {outcomes.total_positive_outcomes}
                      </div>
                    </div>
                  </div>

                  <div className="kpi-grid" style={{ marginTop: 16 }}>
                    <div className="kpi-card">
                      <div className="kpi-label">Active clients</div>
                      <div className="kpi-value">{kpis.total_active}</div>
                    </div>
                    <div className="kpi-card highlight">
                      <div className="kpi-label">Perm housing exit rate</div>
                      <div className="kpi-value">{kpis.perm_housing_pct}%</div>
                    </div>
                    <div className="kpi-card">
                      <div className="kpi-label">No recent contact (&gt;21d)</div>
                      <div className="kpi-value">{kpis.no_recent_contact}</div>
                    </div>
                  </div>

                  <div className="card" style={{ overflowX: "auto" }}>
                    <h2 style={{ marginTop: 0, fontSize: 18 }}>Program Summary</h2>
                    <ProgramSummaryTable programs={programRows} />
                  </div>

                  <div className="card">
                    <h2 style={{ marginTop: 0, fontSize: 18 }}>Services Provided (top)</h2>
                    <div>
                      {svc.slice(0, 12).map((s) => (
                        <div key={s.name} className="service-row">
                          <span>{s.name}</span>
                          <strong>{s.count}</strong>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div style={{ marginTop: 16 }}>
                    <SignOutButton />
                  </div>
                </>
              );
            })()}
          </>
        )}
      </main>
    </>
  );
}
