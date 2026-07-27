import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { resolvePlan } from "../src/config";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

function target(config?: object): string {
  const root = mkdtempSync(join(tmpdir(), "bluepencil-config-"));
  roots.push(root);
  if (config)
    writeFileSync(join(root, ".bluepencil.json"), JSON.stringify(config));
  return root;
}

describe("resolvePlan", () => {
  test("defaults to the style profile", async () => {
    const plan = await resolvePlan(target(), {});
    expect(plan.dictionary).toBe(false);
    expect(plan.files).toEqual(["README.md", "docs/**/*.md"]);
    expect(plan.procedural).toContain("**/SKILL.md");
  });

  test("the ste profile enables the dictionary", async () => {
    const plan = await resolvePlan(target(), { profile: "ste" });
    expect(plan.dictionary).toBe(true);
  });

  test("config file selects profile, files, and word lists", async () => {
    const root = target({
      profile: "ste",
      files: ["manual/**/*.md"],
      wordlists: ["terms/products.txt"],
      vocabularies: ["terms/names.txt"],
    });
    const plan = await resolvePlan(root, {});
    expect(plan.dictionary).toBe(true);
    expect(plan.files).toEqual(["manual/**/*.md"]);
    expect(plan.wordlists).toEqual([resolve(root, "terms/products.txt")]);
    expect(plan.vocabularies).toEqual([resolve(root, "terms/names.txt")]);
  });

  test("custom profiles extend built-ins and layer word lists", async () => {
    const root = target({
      profiles: {
        aerospace: {
          extends: "ste",
          wordlists: ["terms/ata.txt"],
        },
        loose: {
          extends: "ste",
          dictionary: false,
        },
      },
    });
    const aerospace = await resolvePlan(root, { profile: "aerospace" });
    expect(aerospace.dictionary).toBe(true);
    expect(aerospace.wordlists).toEqual([resolve(root, "terms/ata.txt")]);

    const loose = await resolvePlan(root, { profile: "loose" });
    expect(loose.dictionary).toBe(false);
  });

  test("CLI overrides beat the config file", async () => {
    const root = target({ profile: "ste", files: ["manual/**/*.md"] });
    const plan = await resolvePlan(root, {
      profile: "style",
      files: ["README.md"],
    });
    expect(plan.dictionary).toBe(false);
    expect(plan.files).toEqual(["README.md"]);
  });

  test("unknown profiles fail with the available names", async () => {
    expect(resolvePlan(target(), { profile: "nope" })).rejects.toThrow(
      "unknown profile 'nope'. Built-in profiles: style, ste.",
    );
  });

  test("invalid config shapes fail loudly", async () => {
    const root = target({ files: ["ok", 3] });
    expect(resolvePlan(root, {})).rejects.toThrow(
      "'files' must be an array of non-empty strings",
    );
  });
});
