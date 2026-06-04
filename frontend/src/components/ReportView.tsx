import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { getReport, reportPdfUrl, setDecision } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import type { Report } from "../types";
import PrpGauge from "./PrpGauge";

// Buduje HTML pracy z podświetlonymi fragmentami (kolory wg źródła).
function highlight(report: Report): string {
  const { payload } = report;
  // Tekst odtwarzamy z fragmentów + luk; backend nie zwraca pełnego tekstu
  // w tym widoku, więc renderujemy listę fragmentów jako akapity z kolorami.
  const colorOf: Record<string, string> = {};
  payload.sources.forEach((s) => (colorOf[s.id] = s.color));
  return payload.longest
    .map((f) => {
      const c = colorOf[f.source_id] ?? "#94a3b8";
      return `<p><mark style="background:${c}33;box-shadow:inset 0 -2px 0 ${c}">${escape(
        f.text
      )}</mark></p>`;
    })
    .join("");
}
function escape(s: string) {
  return s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]!));
}

export default function ReportView() {
  const { id } = useParams();
  const { role } = useAuth();
  const [report, setReport] = useState<Report | null>(null);
  const [tab, setTab] = useState<"report" | "frag" | "eval">("report");
  const [comment, setComment] = useState("");
  const [decision, setDecisionState] = useState<string | null>(null);

  useEffect(() => {
    if (id) getReport(id).then(setReport);
  }, [id]);

  const highlighted = useMemo(() => (report ? highlight(report) : ""), [report]);

  if (!report) return <p className="text-slate-400">Ładowanie raportu…</p>;
  const p = report.payload;

  async function decide(d: string) {
    if (!id) return;
    await setDecision(id, d, comment);
    setDecisionState(d);
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-2xl font-bold">Raport podobieństwa</h1>
        <Link to="/" className="text-sm text-slate-500">
          ← Powrót do pulpitu
        </Link>
      </div>

      <div className="flex gap-1 border-b border-slate-200 mb-4">
        {(["report", "frag", "eval"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-4 py-2 text-sm font-semibold border-b-2 ${
              tab === t
                ? "border-brand text-brand"
                : "border-transparent text-slate-400"
            }`}
          >
            {t === "report" ? "Raport" : t === "frag" ? `Fragmenty (${p.longest.length})` : "Ocena"}
          </button>
        ))}
      </div>

      {tab === "report" && (
        <div className="grid grid-cols-1 xl:grid-cols-[1fr_340px] gap-5">
          <div>
            {p.manipulation.suspicious ? (
              <div className="bg-red-100 text-red-700 rounded-lg px-4 py-2 text-sm mb-3">
                ⚠ Wykryto próby manipulacji tekstem ({p.manipulation.findings.length}).
              </div>
            ) : (
              <div className="bg-green-100 text-green-700 rounded-lg px-4 py-2 text-sm mb-3">
                ✓ Nie wykryto prób manipulacji tekstem.
              </div>
            )}
            <div
              className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm max-h-[70vh] overflow-auto leading-relaxed"
              dangerouslySetInnerHTML={{ __html: highlighted }}
            />
          </div>

          <aside className="space-y-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
              <h2 className="font-semibold mb-2">Współczynniki PRP</h2>
              <PrpGauge label="PRP 1 — frazy ≥ 5 słów" value={p.prp1} warn={15} bad={25} />
              <PrpGauge label="PRP 2 — frazy ≥ 25 słów" value={p.prp2} warn={5} bad={10} />
              <PrpGauge label="Akty prawne" value={p.legal} warn={20} bad={40} />
              <div className="text-sm text-slate-500 mt-3 space-y-1">
                <div className="flex justify-between">
                  <span>Liczba słów</span>
                  <b>{p.word_count}</b>
                </div>
                <div className="flex justify-between">
                  <span>Liczba znaków</span>
                  <b>{p.char_count}</b>
                </div>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
              <h2 className="font-semibold mb-2">Źródła zapożyczeń</h2>
              {p.sources.length === 0 && (
                <p className="text-slate-400 text-sm">Brak wykrytych zapożyczeń.</p>
              )}
              {p.sources.map((s) => (
                <div key={s.id} className="flex items-center gap-3 py-2 border-b border-slate-100">
                  <span
                    className="w-3.5 h-3.5 rounded"
                    style={{ background: s.color }}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="font-medium truncate text-sm">{s.title}</div>
                    <div className="text-xs text-slate-400">
                      Jaccard {s.jaccard} • cos {s.cosine}
                    </div>
                  </div>
                  <span className="font-bold" style={{ color: s.color }}>
                    {s.percent}%
                  </span>
                </div>
              ))}
            </div>

            <a
              href={reportPdfUrl(report.work_id)}
              className="block text-center bg-white border border-slate-200 rounded-xl py-2.5 text-sm font-medium shadow-sm hover:bg-slate-50"
            >
              🖨 Eksportuj raport do PDF
            </a>
          </aside>
        </div>
      )}

      {tab === "frag" && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
          <h2 className="font-semibold mb-3">Najdłuższe wykryte fragmenty</h2>
          {p.longest.map((f, i) => (
            <div key={i} className="border border-slate-200 rounded-lg p-3 mb-2 bg-slate-50">
              <div className="font-semibold text-sm">
                #{i + 1} — {f.word_count} słów
              </div>
              <div className="text-sm mt-1">„{f.text}”</div>
            </div>
          ))}
        </div>
      )}

      {tab === "eval" && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm max-w-2xl">
          <h2 className="font-semibold mb-3">Ocena promotora</h2>
          {decision && (
            <div className="bg-green-100 text-green-700 rounded-lg px-4 py-2 text-sm mb-3">
              Zapisano decyzję: <b>{decision}</b>
            </div>
          )}
          {role === "promotor" || role === "admin" ? (
            <>
              <textarea
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                rows={4}
                placeholder="Komentarz merytoryczny / uzasadnienie decyzji…"
                className="w-full border border-slate-300 rounded-lg px-3 py-2 mb-3"
              />
              <div className="flex gap-2 flex-wrap">
                <button
                  onClick={() => decide("accepted")}
                  className="bg-accent text-white rounded-lg px-4 py-2 text-sm font-medium"
                >
                  ✓ Zaakceptuj
                </button>
                <button
                  onClick={() => decide("revise")}
                  className="border border-amber-500 text-amber-600 rounded-lg px-4 py-2 text-sm font-medium"
                >
                  ↺ Do poprawy
                </button>
                <button
                  onClick={() => decide("rejected")}
                  className="border border-red-500 text-red-600 rounded-lg px-4 py-2 text-sm font-medium"
                >
                  ✕ Odrzuć
                </button>
              </div>
            </>
          ) : (
            <p className="text-slate-400 text-sm">
              Tylko promotor może wystawić ocenę tej pracy.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
