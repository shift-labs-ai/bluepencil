// Vale runtime management: bluepencil pins one Vale version and fetches the
// matching binary on first use, verified against a recorded checksum and
// cached per user. A preinstalled Vale of the exact pinned version is used
// when already on PATH.

import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

export const VALE_VERSION = "3.15.1";

interface ValeArchive {
  suffix: string;
  sha256: string;
}

const ARCHIVES: Record<string, ValeArchive> = {
  "darwin-arm64": {
    suffix: "macOS_arm64.tar.gz",
    sha256: "968c6d8bf2052bc97aa24274234cc466dbcc249b55ace33dd382c2cdfa93b08c",
  },
  "darwin-x64": {
    suffix: "macOS_64-bit.tar.gz",
    sha256: "9268383c9e244332c4483cb359e52bd4cb030542873e2cafc48e3bbfff6a989a",
  },
  "linux-x64": {
    suffix: "Linux_64-bit.tar.gz",
    sha256: "c024d9c157874fb043d4f24a055d60050d1bb18755251f590593eed5bace1857",
  },
  "linux-arm64": {
    suffix: "Linux_arm64.tar.gz",
    sha256: "281a419e140da11a408935356bab7a4ef770fed047a9d7bd1765c76acd647d01",
  },
};

function cacheDirectory(): string {
  const base =
    process.env.XDG_CACHE_HOME && process.env.XDG_CACHE_HOME.length > 0
      ? process.env.XDG_CACHE_HOME
      : join(homedir(), ".cache");
  return join(base, "bluepencil");
}

function installedValeMatches(): boolean {
  try {
    const probe = Bun.spawnSync(["vale", "--version"], {
      stdout: "pipe",
      stderr: "pipe",
    });
    if (probe.exitCode !== 0) return false;
    return probe.stdout.toString().trim().endsWith(VALE_VERSION);
  } catch {
    // No vale on PATH: fall through to the managed download.
    return false;
  }
}

/** Returns the path (or command) of a Vale binary of the pinned version. */
export async function ensureVale(): Promise<string> {
  if (installedValeMatches()) return "vale";

  const platform = `${process.platform}-${process.arch}`;
  const archive = ARCHIVES[platform];
  if (!archive) {
    throw new Error(
      `bluepencil has no Vale build for ${platform}. Install Vale ${VALE_VERSION} and put it on PATH.`,
    );
  }

  const binary = join(cacheDirectory(), `vale-${VALE_VERSION}`);
  if (existsSync(binary)) return binary;

  const url = `https://github.com/errata-ai/vale/releases/download/v${VALE_VERSION}/vale_${VALE_VERSION}_${archive.suffix}`;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(
      `Failed to download Vale from ${url}: HTTP ${response.status}`,
    );
  }
  const body = new Uint8Array(await response.arrayBuffer());

  const digest = createHash("sha256").update(body).digest("hex");
  if (digest !== archive.sha256) {
    throw new Error(
      `Vale download checksum mismatch for ${platform}: expected ${archive.sha256}, got ${digest}.`,
    );
  }

  const work = join(tmpdir(), `bluepencil-vale-${process.pid}`);
  mkdirSync(work, { recursive: true });
  try {
    const archivePath = join(work, "vale.tar.gz");
    await Bun.write(archivePath, body);
    const extract = Bun.spawnSync(
      ["tar", "-xzf", archivePath, "-C", work, "vale"],
      {
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    if (extract.exitCode !== 0) {
      throw new Error(`Failed to extract Vale: ${extract.stderr.toString()}`);
    }
    mkdirSync(cacheDirectory(), { recursive: true });
    renameSync(join(work, "vale"), binary);
    chmodSync(binary, 0o755);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  return binary;
}
