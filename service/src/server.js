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

const parseJsonObject = (text) => {
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

export function createServiceServer({ manager, token, parseSessionEvent, logger = console }) {
  const fail = (res, error) => {
    const status = Number.isInteger(error?.status) && error.status >= 400 && error.status < 600 ? error.status : 500;
    if (status >= 500) {
      logger.error(`[telegram] erro no serviço: ${error instanceof Error ? error.message : String(error)}`);
      json(res, 500, { error: 'Internal error.' });
      return;
    }
    json(res, status, { error: error instanceof Error ? error.message : 'Invalid request.' });
  };

  return http.createServer(async (req, res) => {
    if (req.headers.authorization !== `Bearer ${token}`) {
      json(res, 401, { error: 'unauthorized' });
      return;
    }

    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const method = req.method ?? 'GET';

    if (url.pathname === '/health' && method === 'GET') {
      json(res, 200, { ok: true });
      return;
    }

    if (url.pathname === '/session-events' && method === 'POST') {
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
        const result = await manager.handleSessionEvent(request);
        json(res, 200, result ?? { ok: true });
      } catch (error) {
        logger.error(`[telegram] falha ao tratar evento: ${error instanceof Error ? error.message : String(error)}`);
        json(res, 200, { ok: false, error: 'could not handle the session event' });
      }
      return;
    }

    if (url.pathname === '/config' && method === 'GET') {
      json(res, 200, manager.getPublicConfig());
      return;
    }

    if (url.pathname === '/agents' && method === 'GET') {
      try {
        json(res, 200, await manager.getAvailableAgents());
      } catch (error) {
        fail(res, error);
      }
      return;
    }

    if (url.pathname === '/config' && method === 'PATCH') {
      try {
        const body = parseJsonObject(await readBody(req));
        if (!body) {
          json(res, 400, { error: 'Invalid JSON body.' });
          return;
        }
        json(res, 200, await manager.setTypingIndicator(body.typingIndicator));
      } catch (error) {
        fail(res, error);
      }
      return;
    }

    if (url.pathname === '/bots' && method === 'POST') {
      try {
        const body = parseJsonObject(await readBody(req));
        if (!body) {
          json(res, 400, { error: 'Invalid JSON body.' });
          return;
        }
        json(res, 200, await manager.addBot(body));
      } catch (error) {
        fail(res, error);
      }
      return;
    }

    const botRoute = /^\/bots\/([^/]+)$/.exec(url.pathname);
    if (botRoute && (method === 'PUT' || method === 'PATCH')) {
      try {
        const body = parseJsonObject(await readBody(req));
        if (!body) {
          json(res, 400, { error: 'Invalid JSON body.' });
          return;
        }
        json(res, 200, await manager.updateBot(decodeURIComponent(botRoute[1]), body));
      } catch (error) {
        fail(res, error);
      }
      return;
    }

    if (botRoute && method === 'DELETE') {
      try {
        json(res, 200, await manager.removeBot(decodeURIComponent(botRoute[1])));
      } catch (error) {
        fail(res, error);
      }
      return;
    }

    json(res, 404, { error: 'not-found' });
  });
}
