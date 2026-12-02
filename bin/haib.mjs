#!/usr/bin/env node
// Explicit A publisher or B shared bridge/tools; no shell/profile mutation.
import { runHaib } from '../src/cli/haib.mjs';
process.exitCode = await runHaib();
