// Pure shared-bridge parser: no file, profile or network access.
export class HaibArgumentError extends Error {
  constructor(message) { super(message); this.name = 'HaibArgumentError'; this.exitCode = 2; }
}
const fail = message => { throw new HaibArgumentError(message); };
const values = new Map([['--client-config', 'clientConfig'], ['--profile-dir', 'profileDir'], ['--project', 'project']]);
const flags = new Map([['--plain', 'plain'], ['--json', 'json'], ['--check', 'check']]);

export function parseHaibArgs(argv) {
  if (!Array.isArray(argv) || argv.some(arg => typeof arg !== 'string' || arg.includes('\x00'))) fail('Invalid command arguments');
  const args = [...argv], options = {}, userArgs = [];
  let command = 'bridge', help = false, version = false;
  if (['codex', 'status', 'help', 'version'].includes(args[0])) command = args.shift();
  else if (args[0] && !args[0].startsWith('-')) fail('Unsupported command; use haib codex -- TOOL_ARGS for tool arguments');
  const set = (key, value) => {
    if (Object.hasOwn(options, key)) fail('Duplicate option');
    options[key] = value;
  };
  while (args.length) {
    const arg = args.shift();
    if (arg === '--') {
      if (command !== 'codex') fail('Tool arguments require haib codex -- TOOL_ARGS');
      userArgs.push(...args); break;
    }
    if (arg === '--help' || arg === '-h') { if (help) fail('Duplicate help option'); help = true; continue; }
    if (arg === '--version' || arg === '-v') { if (version) fail('Duplicate version option'); version = true; continue; }
    if (values.has(arg)) {
      const value = args.shift();
      if (!value || value.startsWith('-')) fail('Option requires a value');
      set(values.get(arg), value); continue;
    }
    if (flags.has(arg)) { set(flags.get(arg), true); continue; }
    fail('Unknown option or argument; use haib codex -- TOOL_ARGS for tool arguments');
  }
  if (options.clientConfig && options.profileDir) fail('Choose either --client-config or --profile-dir');
  if (options.plain && options.json) fail('Choose either --plain or --json');
  if (options.project && command !== 'codex') fail('--project is only available for haib codex');
  if (options.check && command !== 'status') fail('--check is only available for haib status');
  if (options.plain && command !== 'bridge') fail('--plain is only available for the bridge');
  if (options.json && command === 'codex') fail('--json is not a Codex output option; pass tool options after --');
  if (help && (version || command === 'version')) fail('Choose help or version');
  if (version && command !== 'bridge') fail('Use haib --version or haib version');
  if (version || command === 'version') {
    if (Object.keys(options).some(key => key !== 'json') || userArgs.length) fail('Version does not use configuration or tool arguments');
    return { command: 'version', options, userArgs };
  }
  if (help || command === 'help') {
    if (Object.keys(options).length || userArgs.length) fail('Help does not use configuration or tool arguments');
    return { command: 'help', topic: command === 'codex' || command === 'status' ? command : 'bridge', options, userArgs };
  }
  return { command, options, userArgs };
}
