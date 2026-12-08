# CLI spike findings (Task 0)

Date: 2026-12-08. Machine: Windows 10, Node 24, `codex-cli 0.172.0` logged in with a ChatGPT account.

## Codex CLI

### Run (non-interactive)

```
codex exec --json -s workspace-write --skip-git-repo-check -C <cwd> -o <lastMsgFile> [-m <model>] -
```

The prompt goes in on stdin (`-`). Exit code is 0 on success.

- **Image generation works.** The prompt "generate a small cute robot illustration and save it as robot.png" wrote a 512×512 PNG (452 KB) into `<cwd>` in about 60 s. Codex used its built-in `imagegen` skill, and the image appeared as a file in cwd. No dedicated JSON event type announced the file, so created files are detected by scanning cwd mtimes (`listNewFiles`).
- **Final message:** the `-o <file>` contents (plain UTF-8; Turkish text came back intact). It is also the `text` of the last `item.completed` event with `item.type == "agent_message"`.
- **Session id:** the first JSON line is `{"type":"thread.started","thread_id":"<uuid>"}`.
- **Usage:** `{"type":"turn.completed","usage":{"input_tokens":…,"output_tokens":…}}`.
- **Failure:** `{"type":"turn.failed","error":{"message":…}}` plus `{"type":"error","message":…}` lines, with exit code 1.

### Resume

```
codex exec resume --json --skip-git-repo-check -o <lastMsgFile> [-m <model>] <thread_id> -
```

The answer goes in on stdin. `resume` does **not** accept `-C` or `-s`, so run it with the process `cwd` set to the task cwd. Verified: the worker asked `SORU: Robotun gözleri ne renk olsun?`; resume with "kırmızı" continued the same thread (same `thread_id`) and answered with that context.

### Detect

- Installed: `codex --version` → `codex-cli X.Y.Z`.
- Logged in: `codex login status` → stdout contains `Logged in`. Anything else counts as not logged in.
- Models: read `~/.codex/models_cache.json` (or `$CODEX_HOME`) and collect `.models[].slug`, e.g. `gpt-6.2-sol`, `gpt-6.1-terra`, `gpt-5.6-luna`. Skip slugs containing `review` or `reserve`. Do **not** read or log the `identity` field, or `auth.json`.
- Default model: `model = "…"` in `~/.codex/config.toml`.
- Image capable: `codex features list` has the line `image_generation  stable  true`.

### Error table (stderr + JSON `error.message`, case-insensitive)

| Pattern | ErrorKind | Source |
|---|---|---|
| `not supported when using Codex with a ChatGPT account`, `model metadata for .* not found` (only together with turn.failed) | `bad_model` | reproduced |
| `401`, `Unauthorized`, `Missing bearer`, `not logged in` | `auth` | reproduced (empty `CODEX_HOME`) |
| `hit your usage limit`, `usage limit` | `quota` (parse `try again at <time>` / `in N minutes` when present) | user reports (openai/codex#30915, community forum) |
| `429`, `rate limit`, `exceeded retry limit` | `rate_limit` | openai/codex#9135 |
| spawn ENOENT | `not_installed` | — |

Note: with bad auth, Codex retries 5 times (about 10 s) before failing.

## Gemini CLI

**Not installed yet.** Needs the user's OK for `npm install -g @google/gemini-cli` and a login the user does themselves. Until then, the Gemini adapter is built from the CLI's documented flags and checked against the fake CLI. The real-CLI check is pending (see the ledger).

Documented flags to verify: `gemini -p` (non-interactive; prompt via stdin also works), `--output-format json` (`{ response, stats, error }`), `-m <model>`, `--resume <session>`, and `--yolo` / `--approval-mode auto_edit` for writes.

## Changes to the plan

- `resume` for Codex runs with `cwd` set to the task cwd (no `-C`).
- Codex `detect()` reads models from `models_cache.json` instead of a CLI call.
- File detection relies on `listNewFiles` (there is no image event).

## Gemini → Antigravity CLI (agy), 2026-12-08

Gemini CLI 0.72.1 with a personal Google login now fails with:
`This client is no longer supported for Gemini Code Assist for individuals. ... migrate to the Antigravity suite`.
Google stopped serving Gemini CLI for personal and Google AI Pro/Ultra accounts on 2026-06-18. The Gemini worker now runs on the Antigravity CLI (`agy` 1.5.26).

Verified against the real CLI:

| What | Result |
|---|---|
| Install (Windows) | `irm https://antigravity.google/cli/install.ps1 \| iex` puts `agy.exe` in `%LOCALAPPDATA%\agy\bin`; it is **not** added to PATH. Installing from inside the Claude app's sandbox lands in the app's virtualized `Packages\Claude_*\LocalCache`, invisible to the user's terminal. |
| Sign-in | Shares the Antigravity desktop app's Google login. Signed out: `agy models` prints `Please sign in ...`. |
| Models | `agy models` → `id<TAB>name` lines: `gemini-4-{neon,carbon,hydrogen}-{low,medium,high,xhigh}`, `gemini-pro-orchestrator*`, and Claude models (separate quota). |
| Quota | `agy usage` → `Gemini Models<TAB>Five Hour Limit Remaining<TAB>100%<TAB><reset ISO time>` and a weekly line. |
| Headless | `-p ""` plus `--input-format stream-json`; stdin is one line `{"event":"user","message":{"role":"user","content":"..."}}`. Plain stdin text is ignored. |
| Output | `--output-format stream-json`: `{"event":"init","conversation_id":...}`, `step_update` deltas, then `{"event":"result","result":{"status":"SUCCESS"\|"ERROR","response":...,"error":...}}`. |
| Auto-approve | `--dangerously-skip-permissions` (permission_mode `always-proceed`). |
| Resume | `--conversation <conversation_id>` remembered context (asked a secret word, got it back). |
| Images | Built-in `generate_image` tool: a 1024² PNG saved to the asked path in 45 s. |
| Bad model | `status: ERROR`, `invalid model selection ... is not recognized as a known model`. |
