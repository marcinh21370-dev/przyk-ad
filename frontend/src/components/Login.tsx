import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("promotor@uczelnia.pl");
  const [password, setPassword] = useState("promotor123");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await login(email, password);
      navigate("/");
    } catch {
      setError("Nieprawidłowy e-mail lub hasło.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen grid place-items-center bg-gradient-to-br from-brand to-brand-dark p-5">
      <form
        onSubmit={submit}
        className="bg-white rounded-2xl p-9 w-full max-w-md shadow-2xl"
      >
        <div className="w-14 h-14 rounded-xl bg-brand text-white grid place-items-center font-extrabold text-2xl mx-auto mb-4">
          SAP
        </div>
        <h1 className="text-center text-xl font-bold">System Antyplagiatowy</h1>
        <p className="text-center text-slate-500 text-sm mb-6">
          Sprawdzanie oryginalności prac dyplomowych
        </p>

        {error && (
          <div className="bg-red-100 text-red-700 text-sm rounded-lg px-3 py-2 mb-4">
            {error}
          </div>
        )}

        <label className="block text-sm font-semibold mb-1">Adres e-mail</label>
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="w-full border border-slate-300 rounded-lg px-3 py-2 mb-4 focus:outline-none focus:ring-2 focus:ring-blue-200"
        />

        <label className="block text-sm font-semibold mb-1">Hasło</label>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full border border-slate-300 rounded-lg px-3 py-2 mb-5 focus:outline-none focus:ring-2 focus:ring-blue-200"
        />

        <button
          disabled={loading}
          className="w-full bg-accent hover:bg-blue-700 text-white rounded-lg py-2.5 font-semibold disabled:opacity-50"
        >
          {loading ? "Logowanie…" : "Zaloguj się"}
        </button>
        <p className="text-center text-xs text-slate-400 mt-4">
          Konta demo: promotor@uczelnia.pl / promotor123
        </p>
      </form>
    </div>
  );
}
