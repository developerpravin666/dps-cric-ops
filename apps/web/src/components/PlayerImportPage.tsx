import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import { useNavigate } from "react-router-dom";
import * as XLSX from "xlsx";
import { apiRequest, type AuthSession } from "../lib/api";
import { ROLE_META, type PlayerRole } from "./PlayerListPage";

interface ParsedPlayer {
  full_name: string;
  nickname: string | null;
  jersey_number: number | null;
  role: PlayerRole;
}

function normalizeRole(raw?: string): PlayerRole {
  const v = String(raw || "").trim().toLowerCase();
  if (["bat", "batter", "batsman"].includes(v)) return "batter";
  if (["bowl", "bowler"].includes(v)) return "bowler";
  if (["wk", "keeper", "wicket_keeper", "wicketkeeper", "wicket keeper"].includes(v)) {
    return "wicket_keeper";
  }
  return "all_rounder";
}

function parseLines(text: string): ParsedPlayer[] {
  const rows: ParsedPlayer[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.toLowerCase().startsWith("full name") || line.toLowerCase().startsWith("name,")) {
      continue;
    }
    const parts = line.split(",").map((p) => p.trim());
    const name = parts[0];
    if (!name || name.length < 2) continue;

    let nickname: string | null = null;
    let jersey: number | null = null;
    let role: PlayerRole = "all_rounder";

    if (parts.length === 2) {
      if (/^\d+$/.test(parts[1])) jersey = Number(parts[1]);
      else role = normalizeRole(parts[1]);
    } else if (parts.length === 3) {
      if (/^\d+$/.test(parts[1])) {
        jersey = Number(parts[1]);
        role = normalizeRole(parts[2]);
      } else {
        role = normalizeRole(parts[1]);
        if (/^\d+$/.test(parts[2])) jersey = Number(parts[2]);
      }
    } else if (parts.length >= 4) {
      nickname = parts[1] || null;
      if (/^\d+$/.test(parts[2])) jersey = Number(parts[2]);
      role = normalizeRole(parts[3]);
    }

    rows.push({ full_name: name, nickname, jersey_number: jersey, role });
  }
  return rows;
}

function parseExcelRows(records: Record<string, unknown>[]): ParsedPlayer[] {
  const out: ParsedPlayer[] = [];
  for (const row of records) {
    const lookup = (keys: string[]): string => {
      for (const k of Object.keys(row)) {
        const nk = k.trim().toLowerCase();
        if (keys.includes(nk)) {
          return String(row[k] ?? "").trim();
        }
      }
      return "";
    };

    const name = lookup(["full name", "full_name", "name", "player name", "player"]);
    if (!name || name.length < 2) continue;

    const nicknameRaw = lookup(["cricket nickname", "nickname", "nick name", "nick"]);
    const jerseyRaw = lookup(["jersey number", "jersey_number", "jersey", "number", "#"]);
    const roleRaw = lookup(["role", "player role", "type"]);

    const jerseyNum = /^\d+$/.test(jerseyRaw) ? Number(jerseyRaw) : null;
    out.push({
      full_name: name,
      nickname: nicknameRaw || null,
      jersey_number: jerseyNum,
      role: normalizeRole(roleRaw),
    });
  }
  return out;
}

const SAMPLE_CSV = `Rohit Sharma, Hitman, 45, bat
Virat Kohli, Cheeku, 18, bat
MS Dhoni, Captain Cool, 7, wk
Hardik Pandya, Kung Fu, 33, ar
Jasprit Bumrah, Boom, 93, bowl`;

interface Props {
  session: AuthSession | null;
  onRequireAuth: () => void;
}

export function PlayerImportPage({ session, onRequireAuth }: Props) {
  const navigate = useNavigate();
  const [rawText, setRawText] = useState(SAMPLE_CSV);
  const [excelPlayers, setExcelPlayers] = useState<ParsedPlayer[] | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [teams, setTeams] = useState<{ id: string; name: string; short_code: string }[]>([]);
  const [selectedTeamId, setSelectedTeamId] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!session) return;
    apiRequest<{ id: string; name: string; short_code: string }[]>("/players/teams", {}, session.access_token)
      .then((list) => setTeams(list))
      .catch(() => {});
  }, [session]);

  const parsed = useMemo(
    () => (excelPlayers !== null ? excelPlayers : parseLines(rawText)),
    [excelPlayers, rawText]
  );

  const handleExportTemplate = () => {
    const templateRows = [
      { "Full Name": "Rohit Sharma", "Cricket Nickname": "Hitman", "Jersey Number": 45, Role: "bat" },
      { "Full Name": "Jasprit Bumrah", "Cricket Nickname": "Boom", "Jersey Number": 93, Role: "bowl" },
      { "Full Name": "Hardik Pandya", "Cricket Nickname": "Kung Fu", "Jersey Number": 33, Role: "ar" },
      { "Full Name": "MS Dhoni", "Cricket Nickname": "Captain Cool", "Jersey Number": 7, Role: "wk" },
    ];
    const instructionsRows = [
      { Column: "Full Name", Required: "Yes", Notes: "Player full name (min 2 characters)" },
      { Column: "Cricket Nickname", Required: "No", Notes: "Optional nickname (e.g. Hitman)" },
      { Column: "Jersey Number", Required: "No", Notes: "Optional number (0-999)" },
      { Column: "Role", Required: "No", Notes: "Use: bat, bowl, ar, or wk (defaults to ar)" },
    ];

    const wb = XLSX.utils.book_new();
    const wsPlayers = XLSX.utils.json_to_sheet(templateRows);
    wsPlayers["!cols"] = [{ wch: 24 }, { wch: 20 }, { wch: 15 }, { wch: 12 }];
    XLSX.utils.book_append_sheet(wb, wsPlayers, "Players");

    const wsInfo = XLSX.utils.json_to_sheet(instructionsRows);
    wsInfo["!cols"] = [{ wch: 20 }, { wch: 10 }, { wch: 46 }];
    XLSX.utils.book_append_sheet(wb, wsInfo, "Instructions");

    XLSX.writeFile(wb, "players_import_template.xlsx");
  };

  const handleFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErr(null);
    setMsg(null);
    setUploadedFileName(file.name);

    const isExcel = /\.(xlsx|xls)$/i.test(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      try {
        if (isExcel) {
          const data = new Uint8Array(reader.result as ArrayBuffer);
          const wb = XLSX.read(data, { type: "array" });
          const sheet = wb.Sheets[wb.SheetNames[0]];
          const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
          const rows = parseExcelRows(json);
          if (rows.length === 0) {
            setErr("No valid player rows found in Excel file. Check column headers match the template.");
          }
          setExcelPlayers(rows);
        } else {
          setExcelPlayers(null);
          setRawText(String(reader.result || ""));
        }
      } catch {
        setErr("Could not read file. Please upload a valid .xlsx, .xls, or .csv file.");
      }
    };

    if (isExcel) reader.readAsArrayBuffer(file);
    else reader.readAsText(file);
  };

  const handleImport = async () => {
    if (!session) return onRequireAuth();
    if (parsed.length === 0) {
      setErr("Add at least one valid player row before importing.");
      return;
    }
    setErr(null);
    setMsg(null);
    setLoading(true);
    try {
      const payloadPlayers = parsed.map((p) => ({
        ...p,
        team_id: selectedTeamId || null,
      }));
      const res = await apiRequest<{ created: number; skipped: number }>(
        "/players/import",
        { method: "POST", body: JSON.stringify({ players: payloadPlayers }) },
        session.access_token
      );
      setMsg(`Imported ${res.created} players (${res.skipped} duplicate/skipped).`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Bulk import failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <section>
      {err && <div className="alert error">{err}</div>}
      {msg && <div className="alert success">{msg}</div>}

      <div className="card">
        <div className="row-between" style={{ marginBottom: 12 }}>
          <h3 style={{ margin: 0 }}>Import Players (Excel .xlsx / CSV)</h3>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="pad-btn" onClick={handleExportTemplate}>
              ⬇ Export Excel Template (.xlsx)
            </button>
            <button type="button" className="pad-btn" onClick={() => navigate("/players")}>
              ← Back to Players
            </button>
          </div>
        </div>
        <p style={{ color: "var(--muted)", fontSize: "0.86rem", marginTop: 0 }}>
          Step 1: Export the Excel template (<code>players_import_template.xlsx</code>). Step 2:
          Enter player details (<code>bat</code>, <code>bowl</code>, <code>ar</code>,{" "}
          <code>wk</code>). Step 3: Upload it back and click <strong>Import Players</strong>.
        </p>

        <div className="form-grid">
          <div className="grid-2">
            <label className="field">
              <span>Assign to Team (optional)</span>
              <select value={selectedTeamId} onChange={(e) => setSelectedTeamId(e.target.value)}>
                <option value="">Unassigned</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.short_code})
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Upload Excel / CSV File (.xlsx, .xls, .csv)</span>
              <input type="file" accept=".xlsx,.xls,.csv,.txt" onChange={handleFileUpload} />
            </label>
          </div>

          {uploadedFileName && (
            <div className="row-between" style={{ fontSize: "0.85rem", color: "var(--muted)" }}>
              <span>
                Loaded file: <strong>{uploadedFileName}</strong> ({parsed.length} rows detected)
              </span>
              <button
                type="button"
                className="ball-edit-btn"
                onClick={() => {
                  setExcelPlayers(null);
                  setUploadedFileName(null);
                }}
              >
                Clear File
              </button>
            </div>
          )}

          {excelPlayers === null && (
            <label className="field">
              <span>Or Paste CSV Lines (Full Name, Nickname, Jersey, Role)</span>
              <textarea
                rows={6}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                style={{ fontFamily: "monospace" }}
              />
            </label>
          )}

          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              className="pad-btn primary"
              disabled={loading || parsed.length === 0}
              onClick={() => void handleImport()}
            >
              {loading ? "Importing..." : `Import ${parsed.length} Players`}
            </button>
            <button type="button" className="pad-btn" onClick={() => navigate("/players")}>
              Done
            </button>
          </div>
        </div>
      </div>

      <div className="card table-wrap">
        <h3>Preview ({parsed.length})</h3>
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Full Name</th>
              <th>Nickname</th>
              <th>Detected Role</th>
            </tr>
          </thead>
          <tbody>
            {parsed.map((p, idx) => {
              const meta = ROLE_META[p.role];
              return (
                <tr key={`${p.full_name}-${idx}`}>
                  <td>{p.jersey_number ?? "—"}</td>
                  <td><strong>{p.full_name}</strong></td>
                  <td style={{ color: "var(--muted)" }}>{p.nickname || "—"}</td>
                  <td>
                    <span className="role-pill">
                      {meta.icon} {meta.label} ({meta.short})
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
