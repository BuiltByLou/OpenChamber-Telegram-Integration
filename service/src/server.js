import http from 'node:http';

const BODY_MAX = 1_000_000;

const json = (res, status, body) => {
  if (res.writableEnded) return;
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
};

const readBody = (req) => new Promise((resolve, reject) => {
  const chunks = [];
  let size = 0;
  req.on('data', (chunk) => {
    size += chunk.length;
    if (size > BODY_MAX) {
      reject(Object.assign(new Error('body too large'), { tooLarge: true }));
      req.destroy();
      return;
    }
    chunks.push(chunk);
  });
  req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  req.on('error', reject);
});

export function createServiceServer({ bridge, token, parseSessionEvent, logger = console }) {
  return http.createServer(async (req, res) => {
    if (req.headers.authorization !== `Bearer ${token}`) {
      json(res, 401, { error: 'unauthorized' });
      return;
    }

    const url = new URL(req.url ?? '/', 'http://127.0.0.1');

    if (url.pathname === '/health') {
      json(res, 200, { ok: true });
      return;
    }

    if (url.pathname === '/session-events' && req.method === 'POST') {
      let body;
      try {
        body = await readBody(req);
      } catch (error) {
        json(res, error?.tooLarge ? 413 : 500, { ok: false, error: 'could not read the request' });
        return;
      }
      const request = parseSessionEvent(body);
      if (!request) {
        json(res, 400, { ok: false, error: 'not a session event this service understands' });
        return;
      }
      try {
        const result = await bridge.handleSessionEvent(request);
        json(res, 200, result ?? { ok: true });
      } catch (error) {
        logger.error(`[telegram] falha ao tratar evento: ${error instanceof Error ? error.message : String(error)}`);
        json(res, 200, { ok: false, error: 'could not handle the session event' });
      }
      return;
    }

    json(res, 404, { error: 'not-found' });
  });
}
