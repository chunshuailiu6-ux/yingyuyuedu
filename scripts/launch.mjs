import { spawn } from 'node:child_process';
import electronPath from 'electron';

// Some shells/tools set ELECTRON_RUN_AS_NODE=1 globally, which makes the
// Electron binary behave like plain Node. Strip it before launching.
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const child = spawn(electronPath, ['.', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env,
});

child.on('close', (code) => process.exit(code ?? 0));
