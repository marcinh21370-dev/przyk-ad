import type { Entry, Photo, ProfileRecord, Session } from '../types';

export interface MergeData { sessions: Session[]; entries: Entry[]; profile: ProfileRecord[]; photos?: Photo[] }
export interface MergePlan { sessions: Session[]; entries: Entry[]; profile: ProfileRecord[]; photos: Photo[]; closedSkipped: string[]; known: number }

/**
 * DAN-5: merge by entry id and profile record id — idempotent. A session that is closed here is never changed;
 * this device's own sessions keep their record; a copy of another device's open session is replaced by the newer file.
 */
export function planMerge(local: { sessions: Map<string, Session>; entryIds: Set<string>; profileIds: Set<string>; photoIds?: Set<string>; deviceId: string }, inc: MergeData): MergePlan {
  const skip = new Set<string>(), sessions: Session[] = [];
  for (const s of inc.sessions) {
    const l = local.sessions.get(s.id);
    if (l?.status === 'closed') skip.add(s.id);
    else if (!l || l.deviceId !== local.deviceId) sessions.push(s);
  }
  const ok = new Set([...inc.sessions.map((s) => s.id), ...local.sessions.keys()]);
  const take = (sid: string) => ok.has(sid) && !skip.has(sid);
  const entries = inc.entries.filter((e) => take(e.sessionId) && !local.entryIds.has(e.id));
  const profile = inc.profile.filter((p) => take(p.sessionId) && !local.profileIds.has(p.id));
  const photos = (inc.photos ?? []).filter((p) => take(p.sessionId) && !local.photoIds?.has(p.id));
  return { sessions, entries, profile, photos, closedSkipped: [...skip], known: inc.entries.length - entries.length };
}
