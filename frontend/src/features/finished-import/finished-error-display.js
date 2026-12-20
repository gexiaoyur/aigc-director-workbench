// Presentation only: keep the complete receipt and never rewrite task errors.
export function finishedErrorDisplay(value, summary = "操作未完成，请查看详细原因；不会自动重试。") {
  const text = typeof value === "string" ? value : value ? JSON.stringify(value) : "";
  const technical = /stdout|stderr|traceback|stack trace|timeout|timed out|\bCLI\b|\bHTTP\b|\bPID\b|\b[A-Z][A-Z_]{5,}\b|Not Found/i.test(text);
  return text.length > 160 || technical ? { summary, detail: text } : { summary: text, detail: "" };
}
