import { readdir } from 'fs/promises';
import * as path from 'path';

// Mocha 12 runs in the EDITOR's extension host, not the Node 22 launcher.
// VS Code 1.85 embeds Node 18.15, which needs the supported Mocha 10 API.
export function mochaPackage(nodeVersion: string): 'mocha' | 'mocha-vscode-legacy' {
  const [major, minor] = nodeVersion.split('.').map(Number);
  return (major === 20 && minor >= 19) || (major === 22 && minor >= 12) || major > 22
    ? 'mocha' : 'mocha-vscode-legacy';
}

// Do not load glob 15 (Node >=20) into the oldest supported editor.
export async function discoverTests(root: string): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const file = path.join(root, entry.name);
    if (entry.isDirectory()) files.push(...await discoverTests(file));
    else if (entry.isFile() && entry.name.endsWith('.test.js')) files.push(file);
  }
  return files.sort();
}
