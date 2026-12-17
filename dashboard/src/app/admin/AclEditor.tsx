"use client";

import { useState } from "react";
import type { Acl, AclEntry, UserRole } from "@/lib/acl";

interface Props {
  initialAcl: Acl;
  programs: readonly string[];
  adminEmail: string;
}

type EditableRole = Exclude<UserRole, "admin">;

const ROLE_LABELS: Record<EditableRole, string> = {
  executive:         "Executive",
  board:             "Board",
  cm_supervisor:     "Director/CM Supervisor",
  shelter_supervisor: "Shelter Supervisor",
};

const ROLE_COLORS: Record<EditableRole, { bg: string; color: string }> = {
  executive:         { bg: "var(--color-brand-dark)", color: "#fff" },
  board:             { bg: "var(--color-surface-alt)", color: "inherit" },
  cm_supervisor:     { bg: "var(--color-brand)", color: "#fff" },
  shelter_supervisor: { bg: "#5b8c5a", color: "#fff" },
};

const ROLE_DESC: Record<EditableRole, string> = {
  executive:         "All pages and all programs",
  board:             "Executive KPI dashboard only",
  cm_supervisor:     "Executive dashboard + Case Managers + Clients (own program only) + shared dataset upload",
  shelter_supervisor: "Executive dashboard + Clients (own program only)",
};

export function AclEditor({ initialAcl, programs, adminEmail }: Props) {
  const [acl, setAcl] = useState<Acl>(initialAcl);
  const [newEmail, setNewEmail] = useState("");
  const [newRole, setNewRole] = useState<EditableRole>("executive");
  const [newProgram, setNewProgram] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  async function persist(next: Acl) {
    setSaving(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/acl", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      });
      if (!res.ok) throw new Error("Server error");
      setMsg({ text: "Saved.", ok: true });
    } catch {
      setMsg({ text: "Error saving — check the console.", ok: false });
    } finally {
      setSaving(false);
    }
  }

  function addOrUpdate() {
    const email = newEmail.trim().toLowerCase();
    if (!email || email === adminEmail) return;
    const entry: AclEntry =
      (newRole === "cm_supervisor" || newRole === "shelter_supervisor")
        ? { role: newRole, program: newProgram || undefined }
        : { role: newRole };
    const next: Acl = { users: { ...acl.users, [email]: entry } };
    setAcl(next);
    persist(next);
    setNewEmail("");
    setNewRole("executive");
    setNewProgram("");
  }

  function remove(email: string) {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { [email]: _removed, ...rest } = acl.users;
    const next: Acl = { users: rest };
    setAcl(next);
    persist(next);
  }

  const entries = Object.entries(acl.users);

  function RoleBadge({ role }: { role: string }) {
    const colors = ROLE_COLORS[role as EditableRole] ?? { bg: "var(--color-surface-alt)", color: "inherit" };
    return (
      <span
        style={{
          display: "inline-block",
          padding: "2px 8px",
          borderRadius: 4,
          fontSize: 12,
          fontWeight: 600,
          background: colors.bg,
          color: colors.color,
        }}
      >
        {ROLE_LABELS[role as EditableRole] ?? role}
      </span>
    );
  }

  return (
    <div>
      {/* Legend */}
      <div className="card" style={{ marginBottom: 24, display: "flex", gap: 20, flexWrap: "wrap" }}>
        {(Object.entries(ROLE_LABELS) as [EditableRole, string][]).map(([role, label]) => (
          <div key={role} style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <RoleBadge role={role} />
            <span style={{ fontSize: 13, color: "var(--color-muted)" }}>{ROLE_DESC[role]}</span>
          </div>
        ))}
      </div>

      {/* User table */}
      <div className="card" style={{ overflowX: "auto", padding: 0, marginBottom: 24 }}>
        <table>
          <thead>
            <tr>
              <th style={{ padding: "10px 16px", textAlign: "left" }}>Email</th>
              <th style={{ padding: "10px 8px", textAlign: "left" }}>Role</th>
              <th style={{ padding: "10px 8px", textAlign: "left" }}>Program restriction</th>
              <th style={{ padding: "10px 8px" }} />
            </tr>
          </thead>
          <tbody>
            {/* Locked admin row */}
            <tr style={{ background: "var(--color-surface-alt)" }}>
              <td style={{ padding: "8px 16px", fontFamily: "monospace", fontSize: 13 }}>
                {adminEmail}
              </td>
              <td style={{ padding: "8px" }}>
                <span
                  style={{
                    display: "inline-block",
                    padding: "2px 8px",
                    borderRadius: 4,
                    fontSize: 12,
                    fontWeight: 600,
                    background: "#1a1a2e",
                    color: "#fff",
                  }}
                >
                  Admin
                </span>
              </td>
              <td style={{ padding: "8px", color: "var(--color-muted)", fontSize: 12 }}>
                All access — cannot be changed
              </td>
              <td style={{ padding: "8px" }} />
            </tr>

            {/* Editable entries */}
            {entries.length === 0 ? (
              <tr>
                <td
                  colSpan={4}
                  style={{ padding: "16px 16px", color: "var(--color-muted)", fontStyle: "italic" }}
                >
                  No users added yet. Unlisted users are denied sign-in.
                </td>
              </tr>
            ) : (
              entries.map(([email, entry]) => (
                <tr key={email}>
                  <td style={{ padding: "8px 16px", fontFamily: "monospace", fontSize: 13 }}>
                    {email}
                  </td>
                  <td style={{ padding: "8px" }}>
                    <RoleBadge role={entry.role} />
                  </td>
                  <td style={{ padding: "8px", color: "var(--color-muted)" }}>
                    {entry.program ?? "—"}
                  </td>
                  <td style={{ padding: "8px" }}>
                    <button
                      style={{ fontSize: 12, padding: "2px 10px" }}
                      onClick={() => remove(email)}
                      disabled={saving}
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Add / update */}
      <div className="card">
        <h3 style={{ marginTop: 0, marginBottom: 16, fontSize: 14, fontWeight: 700 }}>
          Grant access
        </h3>
        <div
          style={{
            display: "grid",
            gap: 12,
            gridTemplateColumns: "1fr auto auto",
            alignItems: "end",
          }}
        >
          <label>
            Email address
            <input
              type="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addOrUpdate()}
              placeholder="user@firststepcommunities.org"
              style={{ display: "block", marginTop: 4, width: "100%" }}
            />
          </label>

          <label>
            Role
            <select
              value={newRole}
              onChange={(e) => {
                setNewRole(e.target.value as EditableRole);
                setNewProgram("");
              }}
              style={{ display: "block", marginTop: 4 }}
            >
              <option value="executive">Executive</option>
              <option value="board">Board</option>
              <option value="cm_supervisor">Director/CM Supervisor</option>
              <option value="shelter_supervisor">Shelter Supervisor</option>
            </select>
          </label>

          {(newRole === "cm_supervisor" || newRole === "shelter_supervisor") ? (
            <label>
              Program
              <select
                value={newProgram}
                onChange={(e) => setNewProgram(e.target.value)}
                style={{ display: "block", marginTop: 4 }}
              >
                <option value="">— select —</option>
                {programs.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <div />
          )}
        </div>

        <div style={{ marginTop: 16, display: "flex", gap: 12, alignItems: "center" }}>
          <button onClick={addOrUpdate} disabled={saving}>
            {saving ? "Saving…" : "Add / Update"}
          </button>
          {msg && (
            <span
              style={{
                fontSize: 13,
                color: msg.ok ? "var(--color-brand-dark)" : "var(--color-high)",
              }}
            >
              {msg.text}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
