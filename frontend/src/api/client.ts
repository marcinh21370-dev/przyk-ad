import axios from "axios";
import type { AuthInfo, Report, Work } from "../types";

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:8000/api";

export const api = axios.create({ baseURL: API_URL });

// Dołącza token JWT do każdego żądania.
api.interceptors.request.use((config) => {
  const token = localStorage.getItem("sap_token");
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

export async function login(email: string, password: string): Promise<AuthInfo> {
  // OAuth2PasswordRequestForm wymaga pól form-data: username/password.
  const form = new URLSearchParams();
  form.append("username", email);
  form.append("password", password);
  const { data } = await api.post<AuthInfo>("/auth/login", form);
  return data;
}

export async function listWorks(): Promise<Work[]> {
  const { data } = await api.get<Work[]>("/works");
  return data;
}

export async function getReport(workId: string): Promise<Report> {
  const { data } = await api.get<Report>(`/works/${workId}/report`);
  return data;
}

export async function uploadWork(
  file: File,
  title: string,
  workType: string,
  gdpr: boolean
): Promise<Work> {
  const form = new FormData();
  form.append("file", file);
  form.append("title", title);
  form.append("work_type", workType);
  form.append("gdpr_consent", String(gdpr));
  const { data } = await api.post<Work>("/works", form);
  return data;
}

export async function setDecision(
  workId: string,
  decision: string,
  comment: string
): Promise<Work> {
  const { data } = await api.post<Work>(`/works/${workId}/decision`, {
    decision,
    comment,
  });
  return data;
}

export function reportPdfUrl(workId: string): string {
  return `${API_URL}/works/${workId}/report.pdf`;
}
