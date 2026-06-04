import { createContext, useContext, useState, type ReactNode } from "react";
import type { AuthInfo, Role } from "../types";
import { login as apiLogin } from "../api/client";

interface AuthState {
  token: string | null;
  role: Role | null;
  fullName: string | null;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthState | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [auth, setAuth] = useState<AuthInfo | null>(() => {
    const token = localStorage.getItem("sap_token");
    const role = localStorage.getItem("sap_role") as Role | null;
    const name = localStorage.getItem("sap_name");
    return token && role && name
      ? { access_token: token, role, full_name: name }
      : null;
  });

  async function login(email: string, password: string) {
    const info = await apiLogin(email, password);
    localStorage.setItem("sap_token", info.access_token);
    localStorage.setItem("sap_role", info.role);
    localStorage.setItem("sap_name", info.full_name);
    setAuth(info);
  }

  function logout() {
    localStorage.clear();
    setAuth(null);
  }

  return (
    <AuthContext.Provider
      value={{
        token: auth?.access_token ?? null,
        role: auth?.role ?? null,
        fullName: auth?.full_name ?? null,
        login,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth poza AuthProvider");
  return ctx;
}
