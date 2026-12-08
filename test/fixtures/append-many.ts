import { appendEvent } from "../../src/core/events.js";
const n = Number(process.argv[2] ?? 200);
for (let i = 0; i < n; i++) appendEvent({ session: "s", project: "p", kind: "tool_use", text: `${process.pid}-${i}-` + "x".repeat(300) });
