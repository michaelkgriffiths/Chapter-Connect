// In-memory tracker for AI knowledge-base ingestion jobs.
//
// One job per ai_sources row. The frontend polls GET /api/ai/jobs every
// few seconds to render progress. Jobs are lost on server restart — by
// design, since the next refresh starts cleanly.

export type AiJobStatus = "queued" | "running" | "done" | "error";

export interface AiJobState {
  sourceId: number;
  status: AiJobStatus;
  step: string;
  startedAt: number;
  finishedAt: number | null;
  documentsFound: number;
  documentsProcessed: number;
  error: string | null;
  log: string[];
}

const jobs = new Map<number, AiJobState>();

export function startJob(sourceId: number): AiJobState {
  const state: AiJobState = {
    sourceId,
    status: "queued",
    step: "queued",
    startedAt: Date.now(),
    finishedAt: null,
    documentsFound: 0,
    documentsProcessed: 0,
    error: null,
    log: [],
  };
  jobs.set(sourceId, state);
  return state;
}

export function getJob(sourceId: number): AiJobState | undefined {
  return jobs.get(sourceId);
}

export function getAllJobs(): AiJobState[] {
  return Array.from(jobs.values()).sort((a, b) => a.sourceId - b.sourceId);
}

export function updateJob(sourceId: number, patch: Partial<AiJobState>): void {
  const cur = jobs.get(sourceId);
  if (!cur) return;
  jobs.set(sourceId, { ...cur, ...patch });
}

export function appendLog(sourceId: number, line: string): void {
  const cur = jobs.get(sourceId);
  if (!cur) return;
  cur.log.push(`[${new Date().toISOString().slice(11, 19)}] ${line}`);
  if (cur.log.length > 200) cur.log.shift();
}

export function isRunning(sourceId: number): boolean {
  const s = jobs.get(sourceId);
  return !!s && (s.status === "running" || s.status === "queued");
}

export function anyRunning(): boolean {
  return Array.from(jobs.values()).some((s) => s.status === "running" || s.status === "queued");
}
