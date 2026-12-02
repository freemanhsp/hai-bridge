import { loadApplicationConfig } from '../app-config.mjs';
import { defaultPublisherFile } from '../profiles.mjs';
import { runApplication } from '../app-runtime.mjs';

// A-only foreground owner. No agent, B control/TUI, setup or policy mutation.
export async function startPublisher({ serverFile, profileDir } = {}, {
  loadConfig = loadApplicationConfig, resolveDefault = defaultPublisherFile, run = runApplication, ...runtimeOptions
} = {}) {
  let config;
  try {
    if (serverFile && profileDir) throw new Error('Conflicting publisher selection');
    const file = serverFile || await resolveDefault(profileDir);
    config = await loadConfig(file, 'publisher');
    if (config.role !== 'publisher' || !['app-tls', 'app-device'].includes(config.transport)) throw new Error('Invalid publisher');
  } catch { throw Object.assign(new Error('Publisher configuration unavailable'), { code: 'PUBLISHER_CONFIG_INVALID' }); }
  return run(config, runtimeOptions);
}
