// Configuration: profiles select which rule sets and word lists apply.
// bluepencil ships two built-in profiles and lets a target repository define
// its own in `.bluepencil.json`.

import { existsSync } from "node:fs";
import { resolve } from "node:path";

/** A fully resolved lint plan. */
export interface Plan {
  /** File patterns to lint, relative to the target root. */
  files: string[];
  /** Patterns of procedural documents, held to the shorter sentence limit. */
  procedural: string[];
  /** Enforce the approved-word dictionary. */
  dictionary: boolean;
  /** Word-list files layered into the dictionary, absolute paths. */
  wordlists: string[];
  /** Vocabulary files with always-accepted terms, absolute paths. */
  vocabularies: string[];
}

export const BUILT_IN_PROFILES = ["style", "ste"] as const;
export type BuiltInProfile = (typeof BUILT_IN_PROFILES)[number];

const DEFAULT_FILES = ["README.md", "docs/**/*.md"];
const DEFAULT_PROCEDURAL = [
  "skills/**/*.md",
  "**/SKILL.md",
  "runbooks/**/*.md",
];

interface ConfigFile {
  profile?: string;
  files?: string[];
  procedural?: string[];
  wordlists?: string[];
  vocabularies?: string[];
  profiles?: Record<
    string,
    {
      extends?: string;
      dictionary?: boolean;
      wordlists?: string[];
      vocabularies?: string[];
    }
  >;
}

export interface CliOverrides {
  profile?: string;
  files?: string[];
  procedural?: string[];
  wordlists?: string[];
  vocabularies?: string[];
}

function stringArray(value: unknown, name: string): string[] | undefined {
  if (value === undefined) return undefined;
  if (
    !Array.isArray(value) ||
    value.some((item) => typeof item !== "string" || item === "")
  ) {
    throw new Error(
      `bluepencil: '${name}' must be an array of non-empty strings.`,
    );
  }
  return value;
}

async function readConfig(root: string): Promise<ConfigFile> {
  const path = resolve(root, ".bluepencil.json");
  if (!existsSync(path)) return {};
  const raw = (await Bun.file(path).json()) as Record<string, unknown>;
  const config: ConfigFile = {
    profile: typeof raw.profile === "string" ? raw.profile : undefined,
    files: stringArray(raw.files, "files"),
    procedural: stringArray(raw.procedural, "procedural"),
    wordlists: stringArray(raw.wordlists, "wordlists"),
    vocabularies: stringArray(raw.vocabularies, "vocabularies"),
  };
  if (raw.profiles !== undefined) {
    if (
      typeof raw.profiles !== "object" ||
      raw.profiles === null ||
      Array.isArray(raw.profiles)
    ) {
      throw new Error(
        "bluepencil: 'profiles' must be an object of profile definitions.",
      );
    }
    config.profiles = {};
    for (const [name, entry] of Object.entries(
      raw.profiles as Record<string, unknown>,
    )) {
      if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
        throw new Error(`bluepencil: profile '${name}' must be an object.`);
      }
      const definition = entry as Record<string, unknown>;
      if (
        definition.extends !== undefined &&
        typeof definition.extends !== "string"
      ) {
        throw new Error(
          `bluepencil: profile '${name}' has a non-string 'extends'.`,
        );
      }
      if (
        definition.dictionary !== undefined &&
        typeof definition.dictionary !== "boolean"
      ) {
        throw new Error(
          `bluepencil: profile '${name}' has a non-boolean 'dictionary'.`,
        );
      }
      config.profiles[name] = {
        extends: definition.extends as string | undefined,
        dictionary: definition.dictionary as boolean | undefined,
        wordlists: stringArray(
          definition.wordlists,
          `profiles.${name}.wordlists`,
        ),
        vocabularies: stringArray(
          definition.vocabularies,
          `profiles.${name}.vocabularies`,
        ),
      };
    }
  }
  return config;
}

function builtInPlan(
  profile: string,
): Pick<Plan, "dictionary" | "wordlists" | "vocabularies"> {
  switch (profile) {
    case "style":
      return { dictionary: false, wordlists: [], vocabularies: [] };
    case "ste":
      return { dictionary: true, wordlists: [], vocabularies: [] };
    default:
      throw new Error(
        `bluepencil: unknown profile '${profile}'. Built-in profiles: ${BUILT_IN_PROFILES.join(", ")}.`,
      );
  }
}

/** Resolves the lint plan from the config file and CLI overrides. */
export async function resolvePlan(
  root: string,
  overrides: CliOverrides,
): Promise<Plan> {
  const config = await readConfig(root);
  const profileName = overrides.profile ?? config.profile ?? "style";

  let dictionary: boolean;
  let wordlists: string[] = [];
  let vocabularies: string[] = [];

  const custom = config.profiles?.[profileName];
  if (custom) {
    const base = builtInPlan(custom.extends ?? "style");
    dictionary = custom.dictionary ?? base.dictionary;
    wordlists = custom.wordlists ?? [];
    vocabularies = custom.vocabularies ?? [];
  } else {
    ({ dictionary } = builtInPlan(profileName));
  }

  return {
    files: overrides.files ?? config.files ?? DEFAULT_FILES,
    procedural: overrides.procedural ?? config.procedural ?? DEFAULT_PROCEDURAL,
    dictionary,
    wordlists: [
      ...wordlists,
      ...(overrides.wordlists ?? []),
      ...(config.wordlists ?? []),
    ].map((path) => resolve(root, path)),
    vocabularies: [
      ...vocabularies,
      ...(overrides.vocabularies ?? []),
      ...(config.vocabularies ?? []),
    ].map((path) => resolve(root, path)),
  };
}
