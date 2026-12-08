import * as fs from 'node:fs';

// These APIs postdate VS Code 1.85's Node 18.15 extension host. If ambient
// declarations widen, the now-unused expect-error directives must fail CI.
// @ts-expect-error Node 22 API, unavailable in the minimum editor
fs.globSync('*.ts');
// @ts-expect-error Node 22 API, unavailable in the minimum editor
process.getBuiltinModule('fs');

// A supported API remains usable.
fs.readFileSync('package.json', 'utf8');
