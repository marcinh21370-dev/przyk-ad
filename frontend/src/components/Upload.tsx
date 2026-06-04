import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { uploadWork } from "../api/client";

export default function Upload() {
  const navigate = useNavigate();
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [workType, setWorkType] = useState("magisterska");
  const [gdpr, setGdpr] = useState(true);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [drag, setDrag] = useState(false);

  function pick(f: File | undefined) {
    if (!f) return;
    setFile(f);
    if (!title) setTitle(f.name.replace(/\.[^.]+$/, ""));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!file) return setError("Wybierz plik pracy.");
    if (!gdpr) return setError("Wymagana zgoda RODO.");
    setLoading(true);
    try {
      const work = await uploadWork(file, title || file.name, workType, gdpr);
      navigate(work.status === "done" ? `/works/${work.id}` : "/");
    } catch (err: any) {
      setError(err?.response?.data?.detail ?? "Błąd podczas wgrywania pliku.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <h1 className="text-2xl font-bold">Wgraj pracę do analizy</h1>
      <p className="text-slate-500 mb-5">
        Obsługiwane formaty: PDF, DOCX, ODT, TXT • limit 50&nbsp;MB.
      </p>

      <form onSubmit={submit} className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              pick(e.dataTransfer.files[0]);
            }}
            className={`block border-2 border-dashed rounded-xl p-9 text-center cursor-pointer ${
              drag ? "border-accent bg-blue-50" : "border-slate-300 bg-slate-50"
            }`}
          >
            <div className="text-4xl">⬆</div>
            <p className="font-semibold mt-2">
              {file ? file.name : "Przeciągnij plik lub kliknij, aby wybrać"}
            </p>
            <p className="text-xs text-slate-400">PDF, DOCX, ODT, TXT — maks. 50 MB</p>
            <input
              type="file"
              accept=".pdf,.docx,.odt,.txt"
              className="hidden"
              onChange={(e) => pick(e.target.files?.[0])}
            />
          </label>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
          <h2 className="font-semibold mb-3">Metadane zgłoszenia</h2>
          <label className="block text-sm font-semibold mb-1">Tytuł pracy</label>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full border border-slate-300 rounded-lg px-3 py-2 mb-3"
            placeholder="np. Uczenie maszynowe w…"
          />
          <label className="block text-sm font-semibold mb-1">Typ pracy</label>
          <select
            value={workType}
            onChange={(e) => setWorkType(e.target.value)}
            className="w-full border border-slate-300 rounded-lg px-3 py-2 mb-3"
          >
            <option value="licencjacka">Licencjacka</option>
            <option value="magisterska">Magisterska</option>
            <option value="doktorska">Doktorska</option>
          </select>
          <label className="flex items-center gap-2 text-sm mt-2">
            <input
              type="checkbox"
              checked={gdpr}
              onChange={(e) => setGdpr(e.target.checked)}
            />
            Wyrażam zgodę na przetwarzanie danych (RODO).
          </label>

          {error && <div className="text-red-600 text-sm mt-3">{error}</div>}

          <button
            disabled={loading}
            className="w-full bg-accent text-white rounded-lg py-2.5 font-semibold mt-4 disabled:opacity-50"
          >
            {loading ? "Przetwarzanie…" : "▶ Uruchom analizę"}
          </button>
        </div>
      </form>
    </div>
  );
}
