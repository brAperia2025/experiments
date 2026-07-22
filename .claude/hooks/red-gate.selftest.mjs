#!/usr/bin/env node
// Self-test for the red-gate hook + red-prove/red-reset CLIs. Pure node + git;
// no package installs. Run locally and in CI (plugin-ci + the installed copy).
//
// Proves the gate FIRES (denies) in the cases it must, ALLOWS in the cases it
// must, and that red-prove writes a marker only on a failing suite. A gate that
// never blocks is worse than no gate, so this asserts both directions.

import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const RED_GATE = join(HERE, "red-gate.mjs");
const RED_PROVE = join(HERE, "red-prove.mjs");
const RED_RESET = join(HERE, "red-reset.mjs");

let failures = 0;
function check(name, cond) {
  const ok = !!cond;
  process.stdout.write(`${ok ? "ok  " : "FAIL"}  ${name}\n`);
  if (!ok) failures++;
}

// Build a throwaway git repo whose test command we control.
function sandbox(testCommand) {
  const dir = mkdtempSync(join(tmpdir(), "sw-red-"));
  spawnSync("git", ["init", "-q", "-b", "work"], { cwd: dir });
  spawnSync("git", ["config", "user.email", "t@t"], { cwd: dir });
  spawnSync("git", ["config", "user.name", "t"], { cwd: dir });
  mkdirSync(join(dir, ".claude"), { recursive: true });
  writeFileSync(
    join(dir, ".claude", "sw.config.json"),
    JSON.stringify({ testCommand }),
  );
  // one commit so HEAD/branch resolve
  writeFileSync(join(dir, "README.md"), "x\n");
  spawnSync("git", ["add", "-A"], { cwd: dir });
  spawnSync("git", ["commit", "-qm", "init"], { cwd: dir });
  return dir;
}

// Feed a PreToolUse event to the gate; return the parsed deny decision or null.
function gate(dir, toolInputPath, tool = "Edit") {
  const event = JSON.stringify({
    tool_name: tool,
    tool_input: { file_path: toolInputPath },
  });
  const r = spawnSync("node", [RED_GATE], {
    cwd: dir,
    input: event,
    encoding: "utf8",
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
  });
  const out = (r.stdout ?? "").trim();
  if (out === "") return null; // allow
  try {
    return JSON.parse(out).hookSpecificOutput?.permissionDecision ?? null;
  } catch {
    return null;
  }
}

function prove(dir, extra = []) {
  return spawnSync("node", [RED_PROVE, ...extra], {
    cwd: dir,
    encoding: "utf8",
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
  });
}
function reset(dir) {
  return spawnSync("node", [RED_RESET], {
    cwd: dir,
    encoding: "utf8",
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
  });
}

// --- Scenario 1: fresh repo (RED not proven) -----------------------------------
{
  const dir = sandbox("exit 1"); // a suite that fails
  check("no marker: SOURCE edit is DENIED (red first)", gate(dir, "src/app.js") === "deny");
  check("no marker: TEST edit is ALLOWED (writing the failing test)",
    gate(dir, "tests/app.test.js") === null);
  check("no marker: .md edit is ALLOWED (docs exempt)", gate(dir, "docs/x.md") === null);
  rmSync(dir, { recursive: true, force: true });
}

// --- Scenario 2: red-prove refuses a PASSING suite -----------------------------
{
  const dir = sandbox("exit 0"); // a suite that passes -> RED not provable
  const r = prove(dir);
  check("red-prove PASSING suite exits 1 (RED not proven)", r.status === 1);
  check("red-prove PASSING suite writes NO marker (source still denied)",
    gate(dir, "src/app.js") === "deny");
  rmSync(dir, { recursive: true, force: true });
}

// --- Scenario 3: red-prove on a FAILING suite arms GREEN -----------------------
{
  const dir = sandbox("exit 1");
  const r = prove(dir);
  check("red-prove FAILING suite exits 0 (RED proven)", r.status === 0);
  check("marker present: SOURCE edit is ALLOWED (green coding)",
    gate(dir, "src/app.js") === null);
  check("marker present: TEST edit is DENIED (locked during green)",
    gate(dir, "tests/app.test.js") === "deny");
  // red-reset re-arms the red-first guard
  reset(dir);
  check("after red-reset: SOURCE edit is DENIED again",
    gate(dir, "src/app.js") === "deny");
  check("after red-reset: TEST edit is ALLOWED again",
    gate(dir, "tests/app.test.js") === null);
  rmSync(dir, { recursive: true, force: true });
}

// --- Scenario 4: vacuous RED -----------------------------------------------------
{
  const dir = sandbox("exit 0");
  const r = prove(dir, ["--vacuous", "tracer over delivered units"]);
  check("red-prove --vacuous exits 0", r.status === 0);
  check("vacuous marker: SOURCE edit is ALLOWED", gate(dir, "src/app.js") === null);
  const bad = prove(dir, ["--vacuous"]);
  check("red-prove --vacuous with no reason exits 1", bad.status === 1);
  rmSync(dir, { recursive: true, force: true });
}

const git = (dir, ...a) => spawnSync("git", a, { cwd: dir, encoding: "utf8" });

// --- Scenario 5: a command that CANNOT RUN does not prove RED -------------------
{
  const dir = sandbox("sw-no-such-command-xyz --nope"); // command not found -> 127
  const r = prove(dir);
  check("red-prove broken command exits non-0 and != 1 (could-not-run, not a fail)",
    r.status !== 0 && r.status !== 1);
  check("red-prove broken command writes NO marker (source still denied)",
    gate(dir, "src/app.js") === "deny");
  rmSync(dir, { recursive: true, force: true });
}

// --- Scenario 6: a marker from branch A does NOT govern branch B ----------------
{
  const dir = sandbox("exit 1");
  prove(dir); // RED proven on branch 'work'
  check("branch work: SOURCE edit ALLOWED (proven here)", gate(dir, "src/app.js") === null);
  git(dir, "checkout", "-q", "-b", "other");
  check("branch other: SOURCE edit DENIED (work's marker does not govern)",
    gate(dir, "src/app.js") === "deny");
  check("branch other: TEST edit ALLOWED (not locked here)",
    gate(dir, "tests/app.test.js") === null);
  rmSync(dir, { recursive: true, force: true });
}

// --- Scenario 7: a marker from a branch does NOT govern a DETACHED checkout -----
{
  const dir = sandbox("exit 1");
  prove(dir); // proven on 'work'
  const sha = git(dir, "rev-parse", "HEAD").stdout.trim();
  git(dir, "checkout", "-q", sha); // detached HEAD
  check("detached HEAD: SOURCE edit DENIED (branch marker does not govern detached)",
    gate(dir, "src/app.js") === "deny");
  rmSync(dir, { recursive: true, force: true });
}

// --- Scenario 8: Write and MultiEdit are gated like Edit ------------------------
{
  const dir = sandbox("exit 1"); // no marker yet
  check("no marker: WRITE to source is DENIED", gate(dir, "src/app.js", "Write") === "deny");
  check("no marker: MULTIEDIT to source is DENIED",
    gate(dir, "src/app.js", "MultiEdit") === "deny");
  rmSync(dir, { recursive: true, force: true });
}

// --- Scenario 9: workflow's own paths are exempt (even with no marker) ----------
{
  const dir = sandbox("exit 1"); // no marker -> source would be denied
  check("no marker: .claude/ path is EXEMPT", gate(dir, ".claude/hooks/x.mjs") === null);
  check("no marker: .sw/ path is EXEMPT", gate(dir, ".sw/red-proven.json") === null);
  check("no marker: sw.config.json is EXEMPT", gate(dir, ".claude/sw.config.json") === null);
  rmSync(dir, { recursive: true, force: true });
}

// --- Scenario 10: a marker is invalidated when HEAD no longer descends from it --
// (reset --hard backward / force-push / branch recreated on an unrelated line)
{
  const dir = sandbox("exit 1");
  writeFileSync(join(dir, "f2"), "2\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "c1"); // now two commits: c0 (init), c1
  prove(dir); // marker.head = c1 (HEAD)
  check("proven at c1: SOURCE edit ALLOWED", gate(dir, "src/app.js") === null);
  const c0 = git(dir, "rev-list", "--max-parents=0", "HEAD").stdout.trim();
  git(dir, "reset", "--hard", "-q", c0); // HEAD back to c0; c1 no longer reachable
  check("after reset --hard backward: SOURCE edit DENIED (marker head not an ancestor)",
    gate(dir, "src/app.js") === "deny");
  rmSync(dir, { recursive: true, force: true });
}

// --- Scenario 11: a real repo with NO commits yet gets a scoped (not "") marker --
{
  const dir = mkdtempSync(join(tmpdir(), "sw-unborn-"));
  spawnSync("git", ["init", "-q", "-b", "main"], { cwd: dir });
  spawnSync("git", ["config", "user.email", "t@t"], { cwd: dir });
  spawnSync("git", ["config", "user.name", "t"], { cwd: dir });
  mkdirSync(join(dir, ".claude"), { recursive: true });
  writeFileSync(join(dir, ".claude", "sw.config.json"), JSON.stringify({ testCommand: "exit 1" }));
  const r = prove(dir); // no commit yet -> scope "unborn@main"
  check("unborn repo: red-prove FAILING suite exits 0", r.status === 0);
  check("unborn repo: source edit ALLOWED after prove (scoped, not the any-marker path)",
    gate(dir, "src/app.js") === null);
  // The first commit makes the branch born: scope flips "unborn@main" -> "main".
  // The RED proof (head null) must still govern the same branch, not silently
  // invalidate mid-GREEN.
  mkdirSync(join(dir, "src"), { recursive: true });
  writeFileSync(join(dir, "src", "app.js"), "1\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "first");
  check("unborn -> first commit: SOURCE edit still ALLOWED (proof did not move)",
    gate(dir, "src/app.js") === null);
  // A real branch switch after birth still fails-safe.
  git(dir, "checkout", "-q", "-b", "other");
  check("after birth then branch switch: SOURCE edit DENIED (unborn marker does not govern 'other')",
    gate(dir, "src/app.js") === "deny");
  rmSync(dir, { recursive: true, force: true });
}

process.stdout.write(
  failures === 0
    ? "\nred-gate selftest: ALL PASS\n"
    : `\nred-gate selftest: ${failures} FAILURE(S)\n`,
);
process.exit(failures === 0 ? 0 : 1);
