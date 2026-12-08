/** textOnly: an API model that cannot see or change project files (the leader must put everything it needs in the task). note: something the leader must keep in mind (e.g. privacy). */
export interface WorkerInfo { id: string; available: boolean; reason?: string; models: string[]; canGenerateImages: boolean; textOnly?: boolean; note?: string }
/** outputPath: for image tasks, the project-relative path the image must be saved to. */
export interface RunRequest { prompt: string; cwd: string; model?: string; timeoutMs?: number; images?: string[]; outputPath?: string }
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
