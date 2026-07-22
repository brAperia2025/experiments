// Shared helpers for the SW dev-workflow local hook.
//
// Deliberately small. The ONLY rule enforced locally is RED-before-GREEN
// ordering, because that is the one property CI cannot reconstruct from a
// finished diff. Everything else (build/test/typecheck/lint/complexity/secret
// scan/review sign-off) is enforced in PR-based CI, so none of the old
// engine's local machinery — phase enums, per-issue state dirs, sha
// fingerprint manifests, staleness epochs, time budgets, caller-authority
// guards — exists here.

import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Repo root: prefer $CLAUDE_PROJECT_DIR (set at hook runtime). Otherwise ask git
// for the worktree top level (robust to how deeply the hooks are nested), and only
// as a last resort walk up three levels from this file (hooks/lib -> hooks -> root)
// — the layout when installed at <repo>/.claude/hooks/lib or the plugin's own
// harness/hooks/lib. Counting levels is fragile if nested elsewhere, so it is the
// fallback, not the primary.
export function projectRoot() {
  const fromEnv = process.env.CLAUDE_PROJECT_DIR;
  if (fromEnv && existsSync(fromEnv)) return resolve(fromEnv);
  try {
    const r = spawnSync("git", ["rev-parse", "--show-toplevel"], {
      encoding: "utf8",
    });
    if (r.status === 0 && typeof r.stdout === "string" && r.stdout.trim() !== "") {
      return resolve(r.stdout.trim());
    }
  } catch {
    /* fall through */
  }
  const here = dirname(fileURLToPath(import.meta.url)); // hooks/lib
  return resolve(here, "..", "..", "..");
}

// State dir (gitignored): a single marker file, not a state tree.
export const SW_DIR = ".sw";
export function redMarkerPath(root) {
  return join(root, SW_DIR, "red-proven.json");
}

// Config: one small file, all optional.
//   testCommand   the whole-suite test command RED must make fail (default: pnpm run test)
//   testFileRegex basename matcher for "is this a test file" (default: *.test.*)
export const DEFAULT_CONFIG = {
  testCommand: "pnpm run test",
  testFileRegex: "\\.test\\.[^.\\\\/]+$",
};

export function loadConfig(root) {
  const p = join(root, ".claude", "sw.config.json");
  if (!existsSync(p)) return { ...DEFAULT_CONFIG };
  try {
    const raw = JSON.parse(readFileSync(p, "utf8"));
    return {
      testCommand:
        typeof raw?.testCommand === "string" && raw.testCommand.trim() !== ""
          ? raw.testCommand
          : DEFAULT_CONFIG.testCommand,
      testFileRegex:
        typeof raw?.testFileRegex === "string"
          ? raw.testFileRegex
          : DEFAULT_CONFIG.testFileRegex,
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function isTestFile(relOrAbsPath, root) {
  const base = String(relOrAbsPath).split(/[\\/]/).pop() ?? "";
  let re;
  try {
    re = new RegExp(loadConfig(root).testFileRegex);
  } catch {
    re = new RegExp(DEFAULT_CONFIG.testFileRegex);
  }
  return re.test(base);
}

// The scope a RED marker is bound to: the branch name, or "detached@<sha>" when
// HEAD is detached (rebase / bisect / a checked-out tag or commit), or "" ONLY when
// git is genuinely unavailable (no repo). Detached HEAD is deliberately NOT folded
// into "" — a marker recorded on branch `feature-A` must not govern a detached
// checkout, so detached gets its own commit-scoped id and a stale branch marker
// simply fails to match (source edits require a fresh red-prove — fail-safe).
export function currentScope(root) {
  const b = spawnSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  });
  if (b.status === 0 && typeof b.stdout === "string") {
    const name = b.stdout.trim();
    if (name !== "" && name !== "HEAD") return name; // a real branch
  }
  // Detached (or abbrev-ref unavailable): scope to the commit, still stable.
  const s = spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" });
  if (s.status === 0 && typeof s.stdout === "string" && s.stdout.trim() !== "") {
    return "detached@" + s.stdout.trim().slice(0, 12);
  }
  // A real repo with NO commits yet (unborn branch): abbrev-ref and rev-parse
  // both fail, but symbolic-ref names the unborn branch. Scope to it so a marker
  // is still scope-checked (not collapsed to the "any marker counts" fallback).
  const u = spawnSync("git", ["symbolic-ref", "--short", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  });
  if (u.status === 0 && typeof u.stdout === "string" && u.stdout.trim() !== "") {
    return "unborn@" + u.stdout.trim();
  }
  return ""; // git GENUINELY unavailable (not a repo) — the any-marker fallback
}

// The commit HEAD points at now, or null when HEAD does not resolve (unborn repo).
export function currentHead(root) {
  const s = spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" });
  return s.status === 0 && typeof s.stdout === "string" && s.stdout.trim() !== ""
    ? s.stdout.trim()
    : null;
}

// Read the RED marker; null if absent/malformed. Shape: { scope, head, via, detail },
// where via is "failing-test" | "vacuous" and head is the commit RED was proven at
// (null when proven on an unborn branch).
export function readRedMarker(root) {
  const p = redMarkerPath(root);
  if (!existsSync(p)) return null;
  try {
    const m = JSON.parse(readFileSync(p, "utf8"));
    return typeof m?.scope === "string" ? m : null;
  } catch {
    return null;
  }
}

// RED is "proven for the work in progress" when a marker exists AND it was recorded
// in the scope we are in now (branch, or detached commit). A marker from another
// branch/commit does not govern this one.
export function redProvenForScope(root) {
  const m = readRedMarker(root);
  if (!m) return false;
  const scope = currentScope(root);
  // Only when git is GENUINELY unavailable (scope === "") do we fall back to "any
  // marker counts", so the hook never hard-blocks a non-git sandbox forever.
  if (scope === "") return true;
  if (m.scope !== scope) {
    // Unborn -> first-commit transition: a marker proven on the unborn branch
    // (scope "unborn@<b>", head null) still governs branch "<b>" once it gains its
    // first commit. The RED proof did not move — only the branch became born — so
    // this must not silently invalidate mid-GREEN. Any OTHER scope mismatch (a real
    // branch switch or a detached checkout) still fails, fail-safe.
    const bornFromUnborn =
      typeof m.head !== "string" && m.scope === "unborn@" + scope;
    if (!bornFromUnborn) return false;
  }
  // Bind the proof to the commit it was recorded at: the current HEAD must still
  // DESCEND from (or equal) that commit. This invalidates a stale marker after a
  // reset --hard backward, a force-push that rewrote history, or a branch of the
  // same name recreated on an unrelated line — cases the branch-name scope alone
  // cannot tell apart. (A same-name branch recreated at the SAME base commit is
  // the one residual it cannot distinguish; the implement loop's mandatory
  // per-issue red-prove covers that, and CI is the backstop.)
  if (typeof m.head === "string" && m.head !== "") {
    const anc = spawnSync("git", ["merge-base", "--is-ancestor", m.head, "HEAD"], {
      cwd: root,
      encoding: "utf8",
    });
    // 0 = ancestor/equal (valid); 1 = diverged (invalid); anything else (128:
    // unborn/unknown commit) = cannot verify -> do not invalidate on scope match.
    if (anc.status === 1) return false;
  }
  return true;
}

export function writeRedMarker(root, via, detail) {
  const dir = join(root, SW_DIR);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  writeFileSync(
    redMarkerPath(root),
    JSON.stringify(
      {
        scope: currentScope(root),
        head: currentHead(root), // the commit RED was proven at (null if unborn)
        via,
        detail: String(detail ?? "").slice(-1500),
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );
}

export function clearRedMarker(root) {
  const p = redMarkerPath(root);
  if (existsSync(p)) rmSync(p);
}

// Read all of stdin (hook event JSON). Returns {} if empty/unparseable.
export async function readStdinJson() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}
