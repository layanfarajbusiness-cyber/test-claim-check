import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';

const host = '127.0.0.1';
const port = Number(process.env.TEST_CLAIM_CHECK_PORT ?? 4315);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error(
    'TEST_CLAIM_CHECK_PORT must be an integer between 1 and 65535.',
  );
}
const origin = `${host}:${port}`;

const files = [
  ['/', './index.html', 'text/html'],
  ['/review', './review.html', 'text/html'],
  ['/brand.css', './brand.css', 'text/css'],
  ['/landing.css', './landing.css', 'text/css'],
  ['/assets/mark.svg', './assets/mark.svg', 'image/svg+xml'],
  ['/assets/geist.woff2', './assets/geist.woff2', 'font/woff2'],
  ['/assets/geist-mono.woff2', './assets/geist-mono.woff2', 'font/woff2'],
  ['/app.css', './app.css', 'text/css'],
  ['/app.js', './app.js', 'text/javascript'],
  ['/verify.js', '../src/verify.js', 'text/javascript'],
  ['/sentences.js', '../src/sentences.js', 'text/javascript'],
];
const assets = new Map(
  await Promise.all(
    files.map(async ([url, file, type]) => [
      url,
      { body: await readFile(new URL(file, import.meta.url)), type },
    ]),
  ),
);

const [handoff, evidence] = await Promise.all([
  readFile(new URL('../examples/handoff.md', import.meta.url), 'utf8'),
  readFile(new URL('../examples/auth-run.json', import.meta.url), 'utf8'),
]);
assets.set('/example.js', {
  body: Buffer.from(
    `export default ${JSON.stringify({ handoff: handoff.trim(), evidence })};\n`,
  ),
  type: 'text/javascript',
});

const headers = {
  'Cache-Control': 'no-store',
  'Content-Security-Policy':
    "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};

createServer((request, response) => {
  if (request.headers.host !== origin) {
    response.writeHead(400, headers).end();
    return;
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { ...headers, Allow: 'GET, HEAD' }).end();
    return;
  }
  if (request.url === '/favicon.ico') {
    response.writeHead(204, headers).end();
    return;
  }
  const path = request.url.split('?', 1)[0];
  const asset = assets.get(path);
  if (!asset) {
    response.writeHead(404, headers).end();
    return;
  }
  response
    .writeHead(200, {
      ...headers,
      'Content-Type': asset.type.startsWith('font/')
        ? asset.type
        : `${asset.type}; charset=utf-8`,
      'Content-Length': asset.body.length,
    })
    .end(request.method === 'HEAD' ? undefined : asset.body);
}).listen(port, host, () => {
  console.log(`Test Claim Check is available at http://${origin}`);
});
