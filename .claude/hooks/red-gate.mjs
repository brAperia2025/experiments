#!/usr/bin/env node
// red-gate — the ONE local hook. PreToolUse on Edit|Write|MultiEdit.
//
// It enforces exactly one rule that CI cannot see: write the failing test
// FIRST. Two symmetric guards, both keyed off a single branch-scoped marker
// (.sw/red-proven.json) that `red-prove` writes only when the test suite
// actually fails:
//
//   1. RED-first: editing a SOURCE (non-test) file is denied while RED is not
//      proven for this branch. Prove it: write the failing test, then run
//      `node .claude/hooks/red-prove.mjs`.
//   2. Tests-locked-during-GREEN: once RED is proven, editing a TEST file is
//      denied (you would be weakening the test you are supposed to satisfy).
//      To legitimately change tests, run `node .claude/hooks/red-reset.mjs`,
//      edit, then re-prove.
//
// Everything else is a CI concern. This hook writes no other state, has no
// phase enum, no per-issue directories, no fingerprint manifest, no time
// budget. On any internal error it ALLOWS (fail-open) — a local ordering nudge
// must never wedge the session; CI is the hard backstop.
//
// Protocol: emit a deny decision as JSON on stdout and exit 0; allow = exit 0
// with no decision.

import { readStdinJson, projectRoot, isTestFile, redProvenForScope }
  from "./lib/sw-common.mjs";

function allow() {
  process.exit(0);
}

function deny(reason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: reason,
      },
    }),
  );
  process.exit(0);
}

async function main() {
  const event = await readStdinJson();
  const tool = event.tool_name ?? "";
  if (tool !== "Edit" && tool !== "Write" && tool !== "MultiEdit") allow();

  const input = event.tool_input ?? {};
  const path = typeof input.file_path === "string" ? input.file_path : "";
  if (path === "") allow(); // nothing to classify

  const root = projectRoot();

  // Never gate the workflow's own config/state or docs — only real code. Match on
  // path SEGMENTS (not substrings) so the exemption fires identically for absolute
  // and repo-relative paths and never trips on a lookalike like `.claude-utils`.
  const segs = path.split(/[\\/]/);
  const base = segs[segs.length - 1] ?? "";
  if (
    segs.includes(".sw") ||
    segs.includes(".claude") ||
    base === "sw.config.json" ||
    base.endsWith(".md")
  ) {
    allow();
  }

  const test = isTestFile(path, root);
  const proven = redProvenForScope(root);

  if (test && proven) {
    deny(
      "Tests are locked during GREEN. You have a proven failing test on record " +
        "for this branch; editing a test now would weaken the target you are " +
        "implementing to. If the test genuinely needs to change, run " +
        "`node .claude/hooks/red-reset.mjs`, make the change, then re-prove RED " +
        "with `node .claude/hooks/red-prove.mjs`. CI re-checks this on the PR.",
    );
  }

  if (!test && !proven) {
    deny(
      "RED first: write a failing test that describes this change and record the " +
        "failure before editing source. Run `node .claude/hooks/red-prove.mjs` " +
        "(it writes the marker only if the suite actually fails). For a slice that " +
        "is green on first truthful write (a tracer/integration over already-built " +
        'units), record it explicitly: `node .claude/hooks/red-prove.mjs --vacuous ' +
        '"<why>"`.',
    );
  }

  allow();
}

main().catch(() => process.exit(0)); // fail-open: never wedge the session
