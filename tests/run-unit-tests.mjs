import { spawnSync } from 'node:child_process';
import { glob } from 'glob';

// glob 14 provides a library, not the former `glob --cmd` executable.
// Expand explicitly: Node 20 does not expand quoted test globs itself.
const files = await glob('src/git/**/*.test.ts', { nodir: true });
if (files.length === 0) {
  console.error('No unit test files matched.');
  process.exitCode = 1;
} else {
  const result = spawnSync(process.execPath,
    ['--import', import.meta.resolve('tsx'), '--test', ...files.sort()],
    { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.signal) process.kill(process.pid, result.signal);
  else process.exitCode = result.status ?? 1;
}
