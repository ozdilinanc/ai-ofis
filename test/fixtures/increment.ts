import { updateState } from "../../src/core/state.js";
const n = Number(process.argv[2] ?? 100);
for (let i = 0; i < n; i++) updateState(s => { s.daily.calls.x = (s.daily.calls.x ?? 0) + 1; });
