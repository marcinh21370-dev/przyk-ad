export type Role = "student" | "promotor" | "admin";
export type WorkStatus = "new" | "queued" | "processing" | "done" | "error";
export type Decision = "accepted" | "revise" | "rejected";

export interface AuthInfo {
  access_token: string;
  role: Role;
  full_name: string;
}

export interface Work {
  id: string;
  reference_code: string;
  title: string;
  work_type: string;
  status: WorkStatus;
  decision: Decision | null;
  char_count: number;
  word_count: number;
  created_at: string;
}

export interface SourceSummary {
  id: string;
  title: string;
  type: "internal" | "web" | "legal";
  color: string;
  percent: number;
  jaccard: number;
  cosine: number;
}

export interface Fragment {
  source_id: string;
  word_count: number;
  char_start: number;
  char_end: number;
  text: string;
}

export interface ManipulationFinding {
  type: string;
  severity: "warn" | "bad";
  count: number;
  detail: string;
}

export interface ReportPayload {
  prp1: number;
  prp2: number;
  legal: number;
  prp1_phrases: number;
  prp2_phrases: number;
  word_count: number;
  char_count: number;
  manipulation: { suspicious: boolean; findings: ManipulationFinding[] };
  sources: SourceSummary[];
  fragments: Fragment[];
  longest: Fragment[];
}

export interface Report {
  work_id: string;
  prp1: number;
  prp2: number;
  legal_coefficient: number;
  prp1_phrases: number;
  prp2_phrases: number;
  payload: ReportPayload;
}
