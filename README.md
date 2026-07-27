# bluepencil

A zero-config prose quality gate for technical documentation.

bluepencil checks Markdown prose the way a copy editor would: it flags
sentences that run too long, passive constructions, contractions, and terms
with better alternatives. An optional dictionary profile restricts documents
to an approved word list, in the tradition of simplified technical English.
It runs on a pinned [Vale](https://vale.sh) engine that bluepencil downloads,
verifies, and caches automatically — no setup beyond the command itself.

## Usage

```bash
bunx @shift-labs/bluepencil
```

By default bluepencil lints `README.md` and `docs/**/*.md` in the current
directory with the `style` profile. Point it elsewhere and narrow the
patterns as needed:

```bash
bluepencil path/to/repo 'guides/**/*.md'
```

Findings group per file, with the offending text quoted:

```text
README.md
  12:8    error   sentence-length
          Use no more than 25 words in a descriptive sentence.
  14:3    warning passive-voice
          Use the active voice when the agent is known.
          “was written”

1 error, 1 warning in 1 file.
```

The exit code is 0 when no errors remain, 1 when errors exist, and 2 on
failure.

## Profiles

- `style` (default) — sentence-length limits, passive voice, contractions,
  and preferred terms. No dictionary.
- `ste` — everything in `style`, plus an approved-word dictionary: every word
  must appear in the built-in word list or one of your word lists.

Select a profile with `--profile ste` or in the configuration file.

Documents matched by a procedural pattern (`skills/**/*.md`, `**/SKILL.md`,
and `runbooks/**/*.md` by default) are held to a 20-word sentence limit
instead of the descriptive 25.

## Configuration

Add `.bluepencil.json` to the target repository:

```json
{
  "profile": "ste",
  "files": ["README.md", "manual/**/*.md"],
  "procedural": ["manual/procedures/**/*.md"],
  "wordlists": ["terms/domain-words.txt"],
  "vocabularies": ["terms/product-names.txt"],
  "profiles": {
    "maintenance": {
      "extends": "ste",
      "wordlists": ["terms/maintenance.txt"]
    }
  }
}
```

- `wordlists` extend the approved-word dictionary with your domain's words.
- `vocabularies` list always-accepted terms, such as product names.
- `profiles` define named profiles that extend a built-in one; select them
  with `--profile <name>`.

Every option is also available as a CLI flag (`--profile`, `--procedural`,
`--wordlist`, `--vocabulary`); flags override the configuration file.

## Continuous integration

```yaml
- uses: shift-labs-ai/bluepencil@v1
  with:
    profile: style
```

Or run the CLI directly: `bunx @shift-labs/bluepencil . --no-color`.

## The word list

The `ste` profile ships with a built-in list of approximately 1,300 approved
words derived from simplified-technical-English practice, and layers your
`wordlists` and `vocabularies` on top. The dictionary check is deliberately
strict: it exists for documentation that must stay within a controlled
vocabulary, such as operational runbooks and maintenance procedures. For
general documentation, the `style` profile is the intended default.

## Development

```bash
bun install
bun run verify   # biome, typecheck, tests
```

The test suite covers profile resolution, dictionary layering, and
end-to-end lint runs against fixtures.

## License

MIT
