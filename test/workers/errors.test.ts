import { describe, it, expect } from "vitest";
import { classifyError } from "../../src/workers/errors.js";

const GEMINI_SHUTDOWN = [
  "Warning: Windows 10 detected. Some UI features like smooth scrolling may be degraded. Windows 11 is recommended for the best experience.",
  "Warning: True color (24-bit) support not detected. Using a terminal with true color enabled will result in a better visual experience.",
  "YOLO mode is enabled. All tool calls will be automatically approved.",
  "Ripgrep is not available. Falling back to GrepTool.",
  "An unexpected critical error occurred: This client is no longer supported for Gemini Code Assist for individuals. To continue using Gemini, please migrate to the Antigravity suite of products: https://antigravity.google",
].join("\n");

describe("classifyError", () => {
  it("puts the real error line first, not CLI warnings", () => {
    expect(classifyError(GEMINI_SHUTDOWN).message).toMatch(/^An unexpected critical error occurred: This client is no longer supported/);
  });
  it("treats a client that is no longer supported as an auth problem", () => {
    expect(classifyError(GEMINI_SHUTDOWN).kind).toBe("auth");
  });
  it("keeps a plain message as is", () => {
    expect(classifyError("boom").message).toBe("boom");
  });
});
