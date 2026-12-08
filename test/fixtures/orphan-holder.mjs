#!/usr/bin/env node
// Starts a long-lived helper that inherits our stdout, writes its pid, then exits at once.
// The helper keeps the pipe open, so the parent's 'close' event never comes on its own.
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
const helper = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: ["ignore", "inherit", "inherit"], detached: true });
if (process.env.HELPER_PID_FILE) writeFileSync(process.env.HELPER_PID_FILE, String(helper.pid));
helper.unref();
process.stdout.write("bitti\n");
process.exit(0);
