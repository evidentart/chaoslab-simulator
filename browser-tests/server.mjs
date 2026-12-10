import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { build } from 'vite';

// Serve the same production output at the root and a repository subpath.
const root = resolve('dist-web');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
// A test-only direct-engine module lets the browser compare it with the built Worker.
const probeBuild = await build({
  configFile: false,
  logLevel: 'silent',
  build: { write: false, lib: { entry: resolve('src/simulation/engine.ts'), formats: ['es'] } },
});
const probeOutput = Array.isArray(probeBuild) ? probeBuild[0] : probeBuild;
const probe = probeOutput?.output.find((item) => item.type === 'chunk');
if (!probe) throw new Error('Direct-engine test bundle was not produced');

createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    let path = decodeURIComponent(url.pathname);
    for (const prefix of ['/chaoslab/', '/chaoslab-simulator/']) {
      if (path.startsWith(prefix)) {
        path = path.slice(prefix.length - 1);
        break;
      }
    }
    if (path === '/__test__/engine.js') {
      response.writeHead(200, { 'Content-Type': 'text/javascript' });
      response.end(probe.code);
      return;
    }
    if (path === '/') path = '/index.html';
    const file = resolve(root, `.${path}`);
    if (!file.startsWith(root + sep)) throw new Error('Invalid path');
    const data = await readFile(file);
    response.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream' });
    response.end(data);
  } catch {
    response.writeHead(404);
    response.end('Not found');
  }
}).listen(4178, '127.0.0.1');
