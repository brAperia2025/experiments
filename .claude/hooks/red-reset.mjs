#!/usr/bin/env node
// red-reset — clear the RED marker so tests may be edited again.
//
// Use when a test genuinely needs to change after RED was proven: reset, edit
// the test, then re-prove with red-prove.mjs. Clearing the marker re-arms the
// RED-first guard (source edits are blocked again until RED is re-proven), so a
// reset cannot be used to sneak a source-only change past the ordering rule.

import { projectRoot, clearRedMarker, currentScope } from "./lib/sw-common.mjs";

const root = projectRoot();
clearRedMarker(root);
process.stdout.write(
  `RED marker cleared for ${currentScope(root) || "(no git)"}. ` +
    "Tests are editable again; source edits are blocked until you re-prove RED " +
    "(`node .claude/hooks/red-prove.mjs`).\n",
);
process.exit(0);
