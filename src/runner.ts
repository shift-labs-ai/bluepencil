// Lint execution: builds an isolated Vale workspace for the resolved plan,
// runs the pinned Vale, and returns structured findings.

import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plan } from "./config";
import { ensureVale } from "./vale";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export interface Finding {
  file: string;
  line: number;
  column: number;
  severity: "error" | "warning" | "suggestion";
  rule: string;
  message: string;
  /** The text that triggered the finding. */
  match: string;
}

interface ValeAlert {
  Check: string;
  Line: number;
  Message: string;
  Severity: string;
  Span: [number, number];
  Match: string;
}

function readTerms(path: string): string[] {
  return readFileSync(path, "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));
}

/** Builds a Hunspell dictionary from word-list and vocabulary files. */
export function buildDictionary(paths: string[]): string {
  const words = new Set<string>();
  for (const path of paths) {
    for (const term of readTerms(path)) {
      for (const token of term.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []) {
        words.add(token.toLocaleLowerCase("en-US").replaceAll("’", "'"));
      }
    }
  }
  const sorted = [...words].sort();
  return `${sorted.length}\n${sorted.join("\n")}\n`;
}

async function expandFiles(
  root: string,
  patterns: string[],
): Promise<string[]> {
  const files = new Set<string>();
  for (const pattern of patterns) {
    const glob = new Bun.Glob(pattern);
    for await (const path of glob.scan({ cwd: root, onlyFiles: true })) {
      files.add(path);
    }
  }
  return [...files].sort();
}

function valeConfig(stylesPath: string, plan: Plan): string {
  const styles = ["Bluepencil"];
  if (plan.dictionary) styles.push("ApprovedWords");

  const lines = [
    `StylesPath = ${stylesPath}`,
    "MinAlertLevel = suggestion",
    "",
    "[*.md]",
    `BasedOnStyles = ${styles.join(", ")}`,
  ];
  for (const pattern of plan.procedural) {
    lines.push(
      "",
      `[${pattern}]`,
      `BasedOnStyles = ${[...styles, "BluepencilProcedural"].join(", ")}`,
      "Bluepencil.SentenceLength = NO",
    );
  }
  return `${lines.join("\n")}\n`;
}

export interface LintResult {
  findings: Finding[];
  /** Files that matched the plan's patterns. */
  files: string[];
}

export async function lint(root: string, plan: Plan): Promise<LintResult> {
  const files = await expandFiles(root, plan.files);
  if (files.length === 0) return { findings: [], files };

  const vale = await ensureVale();
  const work = mkdtempSync(join(tmpdir(), "bluepencil-"));
  try {
    const stylesPath = join(work, "styles");
    cpSync(join(packageRoot, "styles"), stylesPath, { recursive: true });

    if (plan.dictionary) {
      const wordlists = [
        join(packageRoot, "wordlists", "ste-approved.txt"),
        ...plan.wordlists,
      ];
      const dictionaryDir = join(stylesPath, "config", "dictionaries");
      mkdirSync(dictionaryDir, { recursive: true });
      writeFileSync(
        join(dictionaryDir, "Bluepencil.dic"),
        buildDictionary([...wordlists, ...plan.vocabularies]),
      );
      writeFileSync(join(dictionaryDir, "Bluepencil.aff"), "SET UTF-8\n");
    }

    const configPath = join(work, ".vale.ini");
    writeFileSync(configPath, valeConfig(stylesPath, plan));

    const run = Bun.spawnSync(
      [vale, `--config=${configPath}`, "--output=JSON", ...files],
      {
        cwd: root,
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    // Vale exits 1 when it finds errors; 2 signals a real failure.
    if (run.exitCode !== 0 && run.exitCode !== 1) {
      throw new Error(`Vale failed: ${run.stderr.toString().trim()}`);
    }

    const output = run.stdout.toString().trim();
    const parsed = (output.length > 0 ? JSON.parse(output) : {}) as Record<
      string,
      ValeAlert[]
    >;

    const findings: Finding[] = [];
    for (const [file, alerts] of Object.entries(parsed)) {
      for (const alert of alerts) {
        findings.push({
          file,
          line: alert.Line,
          column: alert.Span[0],
          severity: alert.Severity as Finding["severity"],
          rule: alert.Check,
          message: alert.Message,
          match: alert.Match,
        });
      }
    }
    findings.sort(
      (a, b) =>
        a.file.localeCompare(b.file) || a.line - b.line || a.column - b.column,
    );
    return { findings, files };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
