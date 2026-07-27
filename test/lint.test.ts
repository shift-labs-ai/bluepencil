import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolvePlan } from "../src/config";
import { report } from "../src/report";
import { buildDictionary, lint } from "../src/runner";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

function target(files: Record<string, string>, config?: object): string {
  const root = mkdtempSync(join(tmpdir(), "bluepencil-lint-"));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  if (config)
    writeFileSync(join(root, ".bluepencil.json"), JSON.stringify(config));
  return root;
}

describe("buildDictionary", () => {
  test("merges, tokenizes, and deduplicates word lists", () => {
    const root = target({});
    writeFileSync(join(root, "a.txt"), "USE\nblue pencil\n# comment\n");
    writeFileSync(join(root, "b.txt"), "use\npencil\n");
    expect(buildDictionary([join(root, "a.txt"), join(root, "b.txt")])).toBe(
      "3\nblue\npencil\nuse\n",
    );
  });
});

describe("style profile", () => {
  test("clean prose passes", async () => {
    const root = target({
      "README.md":
        "The tool checks each sentence. Short sentences read well.\n",
    });
    const result = await lint(root, await resolvePlan(root, {}));
    expect(result.findings).toEqual([]);
    expect(report(result, false)).toContain("0 errors, 0 warnings in 1 file.");
  });

  test("flags long sentences, passive voice, and contractions", async () => {
    const long = `The sentence ${"goes on and on ".repeat(8)}until it finally stops.`;
    const root = target({
      "README.md": `${long}\nThe file was written by the tool. Don't do that.\n`,
    });
    const result = await lint(root, await resolvePlan(root, {}));
    const rules = result.findings.map((finding) => finding.rule).sort();
    expect(rules).toContain("Bluepencil.SentenceLength");
    expect(rules).toContain("Bluepencil.PassiveVoice");
    expect(rules).toContain("Bluepencil.Contractions");
    // The style profile never enforces the dictionary.
    expect(rules.some((rule) => rule.startsWith("ApprovedWords"))).toBe(false);
  });

  test("procedural documents use the shorter limit", async () => {
    const sentence =
      // 24 words: over the procedural limit of 20, under the descriptive 25.
      "The operator must press the red button and then wait for the system to show the green light before the next deployment step continues.";
    const root = target({
      "skills/deploy/SKILL.md": `${sentence}\n`,
      "README.md": `${sentence}\n`,
    });
    const plan = await resolvePlan(root, {
      files: ["README.md", "skills/**/*.md"],
    });
    const result = await lint(root, plan);
    const byFile = (file: string) =>
      result.findings.filter(
        (finding) =>
          finding.file.endsWith(file) &&
          finding.rule.includes("SentenceLength"),
      );
    expect(byFile("SKILL.md").length).toBe(1);
    expect(byFile("README.md").length).toBe(0);
  });
});

describe("ste profile", () => {
  test("enforces the built-in approved-word list", async () => {
    const root = target({ "README.md": "Utilize the apparatus.\n" });
    const result = await lint(
      root,
      await resolvePlan(root, { profile: "ste" }),
    );
    const words = result.findings
      .filter((finding) => finding.rule.startsWith("ApprovedWords"))
      .map((finding) => finding.match);
    expect(words).toContain("Utilize");
    expect(words).toContain("apparatus");
  });

  test("extra word lists and vocabularies extend the dictionary", async () => {
    const root = target(
      {
        "README.md": "Calibrate the Fluxomatic.\n",
        "terms/domain.txt": "calibrate\n",
        "terms/products.txt": "Fluxomatic\n",
      },
      {
        profile: "ste",
        wordlists: ["terms/domain.txt"],
        vocabularies: ["terms/products.txt"],
      },
    );
    const result = await lint(root, await resolvePlan(root, {}));
    expect(
      result.findings.filter((f) => f.rule.startsWith("ApprovedWords")),
    ).toEqual([]);
  });

  test("custom profiles select their own lists", async () => {
    const root = target(
      {
        "README.md": "Recalibrate the sensor.\n",
        "terms/maintenance.txt": "recalibrate\nsensor\n",
      },
      {
        profiles: {
          maintenance: { extends: "ste", wordlists: ["terms/maintenance.txt"] },
        },
      },
    );
    const strict = await lint(
      root,
      await resolvePlan(root, { profile: "ste" }),
    );
    expect(strict.findings.length).toBeGreaterThan(0);

    const custom = await lint(
      root,
      await resolvePlan(root, { profile: "maintenance" }),
    );
    expect(
      custom.findings.filter((f) => f.rule.startsWith("ApprovedWords")),
    ).toEqual([]);
  });
});

describe("report", () => {
  test("groups findings per file and quotes the match", async () => {
    const root = target({ "README.md": "The file was written by the tool.\n" });
    const result = await lint(root, await resolvePlan(root, {}));
    const output = report(result, false);
    expect(output).toContain("README.md");
    expect(output).toContain("passive-voice");
    expect(output).toContain("“was written”");
  });
});
