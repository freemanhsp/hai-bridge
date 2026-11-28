#!/usr/bin/env node
// Same foreground owner and default resolution as start; no shell/profile mutation.
import { runHaib } from '../src/cli/haib.mjs';
process.exitCode = await runHaib();
