// serve.mjs: a small web server for this folder. Browsers load a page's JavaScript modules only from a
// web address, not from a file you double-click, so start this and open the address it prints:
//
//     node serve.mjs            (Ctrl+C stops it)
//     node serve.mjs 8081       (another port, if 8080 is busy)
//
// It sends the files in this folder and nothing else, and tells the browser not to keep old copies, so a
// reload always shows your latest change. You do not need to change this file.

import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.argv[2] || process.env.PORT || 8080);
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
};

function send(res, status, type, body) {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(body);
}

const server = createServer(async (req, res) => {
  let rel;
  try {
    rel = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch {
    return send(res, 400, 'text/plain; charset=utf-8', 'Bad address');
  }
  const file = path.join(ROOT, rel.endsWith('/') ? `${rel}index.html` : rel);
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) {
    return send(res, 403, 'text/plain; charset=utf-8', 'Not allowed');
  }
  try {
    if ((await stat(file)).isDirectory()) {
      res.writeHead(301, { Location: `${rel}/` });
      return res.end();
    }
    const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
    return send(res, 200, type, await readFile(file));
  } catch {
    // Like GitHub Pages and Netlify: if this folder has a 404.html, it is the page for an address that
    // leads nowhere.
    try {
      return send(res, 404, TYPES['.html'], await readFile(path.join(ROOT, '404.html')));
    } catch {
      return send(res, 404, 'text/plain; charset=utf-8', `Not found: ${rel}`);
    }
  }
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.log(`Port ${PORT} is busy (is the server already running in another terminal?).`);
    console.log(`Stop the other one with Ctrl+C, or run: node serve.mjs ${PORT + 1}`);
  } else {
    console.log(`The server could not start: ${err.message}`);
  }
  process.exit(1);
});

server.listen(PORT, () => {
  console.log(`Open http://localhost:${PORT} in your browser. Press Ctrl+C to stop.`);
});
