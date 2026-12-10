import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Next forks the dev server and drops its CLI flags. Pass a marker from this fixed-host launcher.
const args = process.argv.slice(2);
if (args.some(arg => arg === '--' || arg.startsWith('--hostname') || arg.startsWith('-H'))) {
  throw new Error('The development server uses a fixed loopback hostname');
}
process.env.FOXY_LOOPBACK_DEV = '1';
const nextCli = resolve('node_modules/next/dist/bin/next');
process.argv = [process.execPath, nextCli, 'dev', '--hostname', '127.0.0.1', ...args];
await import(pathToFileURL(nextCli).href);
