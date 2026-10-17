import { createRequire } from 'node:module';

const require = createRequire(new URL('./apps/api/package.json', import.meta.url));
const { tsImport } = require('tsx/esm/api');

await tsImport('./apps/api/src/index.ts', import.meta.url);
