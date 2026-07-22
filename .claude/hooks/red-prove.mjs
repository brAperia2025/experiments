#!/usr/bin/env node
// red-prove — record that RED is proven for the current branch.
//
//   node .claude/hooks/red-prove.mjs                run the test command; write the
//                                                   marker ONLY if it exits non-zero
//   node .claude/hooks/red-prove.mjs --vacuous "why"  record a vacuous RED (a slice
//                                                   green on first truthful write:
//                                                   a tracer/integration over units
//                                                   already delivered — no failing
//                                                   run to show). The reason is stored.
//
// Exit 0 on marker written; 1 when the suite PASSES (RED not proven — there is
// nothing failing to implement toward) or on bad usage. Run by the main loop as
// it drives the red/green loop; the red-gate hook reads the marker it writes.

import { spawnSync } from "node:child_process";
import { projectRoot, loadConfig, writeRedMarker, currentScope }
  from "./lib/sw-common.mjs";

const root = projectRoot();
const args = process.argv.slice(2);

if (args[0] === "--vacuous") {
  const why = args.slice(1).join(" ").trim();
  if (why === "") {
    process.stderr.write(
      'usage: red-prove.mjs --vacuous "<reason>"  (a justification is required)\n',
    );
    process.exit(1);
  }
  writeRedMarker(root, "vacuous", why);
  process.stdout.write(
    `RED recorded as VACUOUS on ${currentScope(root) || "(no git)"}: ${why}\n`,
  );
  process.exit(0);
}

const cmd = loadConfig(root).testCommand;
process.stdout.write(`RED check: running test command \`${cmd}\` — it must FAIL...\n`);
// A generous wall-clock cap so a hung command (watch mode, a wedged dependency, a
// prompt) cannot hang red-prove forever. On timeout spawnSync returns status:null
// + a signal, which the "could not run" branch below already treats as RED NOT
// PROVEN (no marker) — fail-safe. Overridable via RED_PROVE_TIMEOUT_MS.
const timeoutMs =
  Number.parseInt(process.env.RED_PROVE_TIMEOUT_MS ?? "", 10) || 600000;
const r = spawnSync(cmd, {
  cwd: root,
  shell: true,
  encoding: "utf8",
  env: process.env,
  timeout: timeoutMs,
  killSignal: "SIGKILL",
});
const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;

// A FAILING TEST is a clean non-zero exit. A command that could not RUN is not a
// failing test and must NOT prove RED — otherwise a missing/misconfigured
// testCommand (e.g. pnpm not installed) silently unlocks all source editing.
// Distinguish: spawn error / killed by signal (status === null, error set), and
// "command not found / not executable" (127 / 126), from a real suite failure.
if (r.error || r.status === null) {
  process.stderr.write(
    "RED NOT PROVEN: the test command could NOT RUN " +
      `(${r.error ? r.error.message : "terminated by signal " + r.signal}). ` +
      "This is not a failing test. Fix `testCommand` in .claude/sw.config.json, then " +
      "re-run. No marker written.\n",
  );
  process.exit(2);
}
if (r.status === 127 || r.status === 126) {
  process.stderr.write(
    `RED NOT PROVEN: the test command was not found or not executable (exit ${r.status}). ` +
      "This is not a failing test — check `testCommand` in .claude/sw.config.json. " +
      "No marker written.\n",
  );
  process.exit(2);
}
if (r.status === 0) {
  process.stderr.write(
    "RED NOT PROVEN: the test command PASSED. A test that passes before the code " +
      "exists proves nothing. Write a test that FAILS for the missing behavior, then " +
      "re-run. If this slice is legitimately green on first write (a tracer over " +
      'already-built units), record it as vacuous: red-prove.mjs --vacuous "<why>".\n',
  );
  process.exit(1);
}

writeRedMarker(root, "failing-test", out);
process.stdout.write(
  `RED proven on ${currentScope(root) || "(no git)"} (test command exited ` +
    `${r.status}). You may now edit source; tests are locked until you red-reset.\n`,
);
process.exit(0);
