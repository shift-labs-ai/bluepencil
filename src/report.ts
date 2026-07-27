// Reporting: findings grouped per file with the offending text quoted.

import type { Finding, LintResult } from "./runner";

const RESET = "\u001b[0m";
const BOLD = "\u001b[1m";
const RED = "\u001b[31m";
const YELLOW = "\u001b[33m";
const DIM = "\u001b[2m";

function color(enabled: boolean, code: string, text: string): string {
  return enabled ? `${code}${text}${RESET}` : text;
}

function shortRule(rule: string): string {
  // "Bluepencil.SentenceLength" -> "sentence-length"
  const name = rule.split(".").pop() ?? rule;
  return name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
}

function quote(match: string): string {
  const flat = match.replaceAll("\n", " ").trim();
  return flat.length > 72 ? `${flat.slice(0, 69)}...` : flat;
}

export function report(result: LintResult, useColor: boolean): string {
  const lines: string[] = [];
  let currentFile = "";

  for (const finding of result.findings) {
    if (finding.file !== currentFile) {
      if (currentFile !== "") lines.push("");
      currentFile = finding.file;
      lines.push(color(useColor, BOLD, finding.file));
    }
    const severity =
      finding.severity === "error"
        ? color(useColor, RED, "error")
        : color(useColor, YELLOW, finding.severity);
    const location = `${finding.line}:${finding.column}`.padEnd(8);
    lines.push(
      `  ${location}${severity.padEnd(useColor ? 16 : 8)}${shortRule(finding.rule)}`,
    );
    lines.push(`          ${finding.message}`);
    if (finding.match.length > 0) {
      lines.push(color(useColor, DIM, `          “${quote(finding.match)}”`));
    }
  }

  const errors = result.findings.filter(
    (finding) => finding.severity === "error",
  ).length;
  const warnings = result.findings.filter(
    (finding) => finding.severity === "warning",
  ).length;
  if (lines.length > 0) lines.push("");
  lines.push(
    `${errors} error${errors === 1 ? "" : "s"}, ${warnings} warning${warnings === 1 ? "" : "s"} in ${result.files.length} file${result.files.length === 1 ? "" : "s"}.`,
  );
  return lines.join("\n");
}
