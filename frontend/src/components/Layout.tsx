import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";

const ROLE_LABEL: Record<string, string> = {
  student: "Student",
  promotor: "Promotor",
  admin: "Administrator",
};

export default function Layout() {
  const { fullName, role, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  const nav = [
    { to: "/", label: "Pulpit", icon: "▦" },
    ...(role !== "admin" ? [{ to: "/upload", label: "Wgraj pracę", icon: "⬆" }] : []),
  ];

  return (
    <div className="min-h-screen flex flex-col">
      <header className="bg-brand text-white px-6 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-white text-brand grid place-items-center font-extrabold">
            SAP
          </div>
          <div>
            <div className="font-semibold leading-tight">System Antyplagiatowy</div>
            <div className="text-xs text-blue-200">Sprawdzanie oryginalności prac</div>
          </div>
        </div>
        <div className="flex items-center gap-4 text-sm">
          <span className="bg-white/15 border border-white/25 rounded-full px-3 py-1">
            {role ? ROLE_LABEL[role] : ""}
          </span>
          <span>{fullName}</span>
          <button
            onClick={() => {
              logout();
              navigate("/login");
            }}
            className="border border-white/40 rounded-md px-3 py-1 hover:bg-white/10"
          >
            Wyloguj
          </button>
        </div>
      </header>

      <div className="flex flex-1">
        <nav className="w-56 bg-white border-r border-slate-200 p-3">
          <div className="text-xs uppercase tracking-wide text-slate-400 px-3 my-2">
            Nawigacja
          </div>
          {nav.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium mb-1 ${
                pathname === item.to
                  ? "bg-brand-light text-brand"
                  : "text-slate-700 hover:bg-slate-50"
              }`}
            >
              <span className="w-4 text-center">{item.icon}</span>
              {item.label}
            </Link>
          ))}
        </nav>
        <main className="flex-1 p-7 max-w-[1280px]">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
