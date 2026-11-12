import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function projectLicense() {
  let root;
  return {
    name: 'project-license',
    apply: 'build',
    configResolved(config) { root = config.root; },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'LICENSE', source: readFileSync(resolve(root, 'LICENSE')) });
    },
  };
}

export default defineConfig({
  plugins: [projectLicense()],
  // Vite's license report covers the main bundle; review Worker dependencies separately.
  build: { license: { fileName: 'licenses.md' } },
});
