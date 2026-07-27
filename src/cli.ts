#!/usr/bin/env bun

// bluepencil: a prose quality gate for technical documentation.
//
//   bluepencil [target] [file patterns...] [options]
//
// Options:
//   --profile <name>      style (default), ste, or a profile from .bluepencil.json
//   --procedural <glob>   pattern of procedural documents (repeatable)
//   --wordlist <path>     additional approved-word list (repeatable)
//   --vocabulary <path>   additional accepted-term list (repeatable)
//   --no-color            plain output

import { resolve } from "node:path";
import { type CliOverrides, resolvePlan } from "./config";
import { report } from "./report";
import { lint } from "./runner";

const VERSION = "0.1.0";

function usage(): string {
  return [
    "Usage: bluepencil [target] [file patterns...] [options]",
    "",
    "Options:",
    "  --profile <name>      style (default), ste, or a profile from .bluepencil.json",
    "  --procedural <glob>   pattern of procedural documents (repeatable)",
    "  --wordlist <path>     additional approved-word list (repeatable)",
    "  --vocabulary <path>   additional accepted-term list (repeatable)",
    "  --no-color            plain output",
    "  --version, --help",
  ].join("\n");
}

const args = process.argv.slice(2);
if (args.includes("--version")) {
  console.log(`bluepencil ${VERSION}`);
  process.exit(0);
}
if (args.includes("--help")) {
  console.log(usage());
  process.exit(0);
}

const overrides: CliOverrides = {};
const positional: string[] = [];
let useColor = process.stdout.isTTY === true;

function append(list: string[] | undefined, value: string): string[] {
  const values = list ?? [];
  values.push(value);
  return values;
}

const takesValue: Record<string, (value: string) => void> = {
  "--profile": (value) => {
    overrides.profile = value;
  },
  "--procedural": (value) => {
    overrides.procedural = append(overrides.procedural, value);
  },
  "--wordlist": (value) => {
    overrides.wordlists = append(overrides.wordlists, value);
  },
  "--vocabulary": (value) => {
    overrides.vocabularies = append(overrides.vocabularies, value);
  },
};

for (let index = 0; index < args.length; index++) {
  const argument = args[index];
  if (argument === "--no-color") {
    useColor = false;
  } else if (argument in takesValue) {
    const value = args[++index];
    if (value === undefined) {
      console.error(`bluepencil: ${argument} requires a value.`);
      process.exit(2);
    }
    takesValue[argument](value);
  } else if (argument.startsWith("--")) {
    console.error(`bluepencil: unknown option ${argument}.\n\n${usage()}`);
    process.exit(2);
  } else {
    positional.push(argument);
  }
}

const root = resolve(positional.shift() ?? process.cwd());
if (positional.length > 0) overrides.files = positional;

try {
  const plan = await resolvePlan(root, overrides);
  const result = await lint(root, plan);
  console.log(report(result, useColor));
  const failed = result.findings.some(
    (finding) => finding.severity === "error",
  );
  process.exit(failed ? 1 : 0);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(2);
}
