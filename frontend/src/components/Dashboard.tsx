import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { listWorks } from "../api/client";
import type { Work } from "../types";

const STATUS: Record<string, { label: string; cls: string }> = {
  new: { label: "Nowa", cls: "bg-blue-100 text-brand" },
  queued: { label: "W kolejce", cls: "bg-amber-100 text-amber-700" },
  processing: { label: "W analizie", cls: "bg-amber-100 text-amber-700" },
  done: { label: "Gotowy raport", cls: "bg-green-100 text-green-700" },
  error: { label: "Błąd", cls: "bg-red-100 text-red-700" },
};

const DECISION: Record<string, { label: string; cls: string }> = {
  accepted: { label: "Zaakceptowana", cls: "bg-green-100 text-green-700" },
  revise: { label: "Do poprawy", cls: "bg-amber-100 text-amber-700" },
  rejected: { label: "Odrzucona", cls: "bg-red-100 text-red-700" },
};

export default function Dashboard() {
  const [works, setWorks] = useState<Work[]>([]);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    listWorks()
      .then(setWorks)
      .finally(() => setLoading(false));
  }, []);

  return (
    <div>
      <div className="flex items-end justify-between mb-5">
        <div>
          <h1 className="text-2xl font-bold">Pulpit</h1>
          <p className="text-slate-500">Przegląd prac dyplomowych i ich statusów.</p>
        </div>
        <Link
          to="/upload"
          className="bg-accent text-white rounded-lg px-4 py-2 text-sm font-medium"
        >
          ⬆ Wgraj pracę
        </Link>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
        <table className="w-full">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-slate-400">
              <th className="px-4 py-3">Kod</th>
              <th className="px-4 py-3">Tytuł</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Decyzja</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-slate-400">
                  Ładowanie…
                </td>
              </tr>
            )}
            {!loading && works.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-slate-400">
                  Brak prac. Wgraj pierwszą pracę.
                </td>
              </tr>
            )}
            {works.map((w) => (
              <tr
                key={w.id}
                className="border-t border-slate-100 hover:bg-slate-50 cursor-pointer"
                onClick={() => w.status === "done" && navigate(`/works/${w.id}`)}
              >
                <td className="px-4 py-3 font-semibold">{w.reference_code}</td>
                <td className="px-4 py-3">
                  {w.title}
                  <div className="text-xs text-slate-400">
                    {w.work_type} • {w.word_count} słów
                  </div>
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`text-xs font-semibold rounded-full px-3 py-1 ${
                      STATUS[w.status]?.cls
                    }`}
                  >
                    {STATUS[w.status]?.label}
                  </span>
                </td>
                <td className="px-4 py-3">
                  {w.decision ? (
                    <span
                      className={`text-xs font-semibold rounded-full px-3 py-1 ${
                        DECISION[w.decision].cls
                      }`}
                    >
                      {DECISION[w.decision].label}
                    </span>
                  ) : (
                    <span className="text-slate-300">—</span>
                  )}
                </td>
                <td className="px-4 py-3 text-right">
                  {w.status === "done" && (
                    <Link
                      to={`/works/${w.id}`}
                      className="text-accent text-sm font-medium"
                      onClick={(e) => e.stopPropagation()}
                    >
                      Otwórz raport →
                    </Link>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
