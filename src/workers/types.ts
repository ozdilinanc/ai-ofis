export interface WorkerInfo { id: string; available: boolean; reason?: string; models: string[]; canGenerateImages: boolean }
export interface RunRequest { prompt: string; cwd: string; model?: string; timeoutMs?: number; images?: string[] }
export type ErrorKind = "rate_limit" | "quota" | "auth" | "not_installed" | "timeout" | "bad_model" | "other";
export interface WorkerError { kind: ErrorKind; message: string; retryAfterSec?: number }
export interface RunResult { ok: boolean; sessionId?: string; text: string; question?: string; files: string[]; durationMs: number; error?: WorkerError }
export interface WorkerAdapter {
  id: string;
  detect(): Promise<WorkerInfo>;
  run(req: RunRequest): Promise<RunResult>;
  resume(sessionId: string, answer: string, req: RunRequest): Promise<RunResult>;
}
export interface AdapterOptions { bin?: string; binArgs?: string[] }
