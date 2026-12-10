import { createHmac } from 'node:crypto';
import { request } from 'node:http';
import type { IncomingHttpHeaders, ServerResponse } from 'node:http';
import { createServer } from 'node:https';
import type { ServerOptions } from 'node:https';
import { publicOriginValid } from './admission.ts';
import { operation } from './operations.ts';
import { liveAgreementCookie, liveAgreementCookieValue } from '../shared/legal.ts';

const livePostPaths = new Set(['/api/investigations', '/api/lifecycle']);
const admittedPostPaths = new Set([...livePostPaths, '/api/legal/acceptance']);
const hopHeaders = ['connection', 'keep-alive', 'transfer-encoding', 'trailer', 'upgrade', 'te', 'proxy-authorization', 'proxy-authenticate'];
const privateHeaders = new Set(['forwarded', 'x-real-ip', 'via', 'x-foxy-client-proof', 'x-foxy-origin-check',
  'x-foxy-origin-marker', 'authorization', 'cookie']);
const mac = (key: string, text: string) => createHmac('sha256', key).update(text).digest('hex');

function end(res: ServerResponse, status: number) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify({ error: { code: 'public_unavailable', message: 'This request could not be served.' } }));
}

function endToEnd(headers: IncomingHttpHeaders) {
  const omitted = new Set([...hopHeaders, ...(headers.connection ?? '').toLowerCase().split(',').map(name => name.trim())]);
  return Object.fromEntries(Object.entries(headers).filter(([name]) => !omitted.has(name)));
}

export function httpsIngress(config: { origin: string; key: string; originPort: number; tls: ServerOptions }) {
  if (!publicOriginValid(config.origin, config.key) || !Number.isInteger(config.originPort) ||
      config.originPort < 1 || config.originPort > 65535) throw new Error('Invalid HTTPS ingress configuration');
  const host = new URL(config.origin).host;
  const edge = createServer({ ...config.tls, minVersion: 'TLSv1.2', requestTimeout: 10_000,
    headersTimeout: 5000, keepAliveTimeout: 5000, maxHeaderSize: 16_384 }, (req, res) => {
    const path = req.url;
    if (req.headers.host !== host || !path?.startsWith('/') || path.startsWith('//')) return end(res, 400);
    const client = req.socket.remoteAddress;
    if (!client) return end(res, 503);
    const isAdmittedPost = admittedPostPaths.has(path) && req.method === 'POST';
    const headers = endToEnd(req.headers);
    const cookies = headers.cookie;
    for (const name of Object.keys(headers)) {
      if (privateHeaders.has(name) || name.startsWith('x-forwarded-')) delete headers[name];
    }
    if (isAdmittedPost) {
      if (req.headers.origin !== undefined && req.headers.origin !== config.origin) return end(res, 400);
      if (Number(req.headers['content-length']) > 1024) return end(res, 413);
      const expires = Math.floor(Date.now() / 1000) + 30;
      const id = mac(config.key, 'foxy:peer:v1:' + client);
      headers['x-foxy-client-proof'] = `v1.${expires}.${id}.${mac(config.key, `foxy:investigation:v1:${expires}:${id}`)}`;
      if (livePostPaths.has(path) && typeof cookies === 'string') {
        const value = liveAgreementCookieValue(cookies);
        if (value) headers.cookie = `${liveAgreementCookie}=${value}`;
      }
      delete headers['accept-encoding'];
    } else if (req.method !== 'GET' && req.method !== 'HEAD') return end(res, 405);

    const upstream = request({ hostname: '127.0.0.1', port: config.originPort, path, headers, method: req.method }, origin => {
      const responseHeaders = endToEnd(origin.headers);
      delete responseHeaders['x-foxy-origin-marker'];
      res.writeHead(origin.statusCode ?? 502, responseHeaders);
      res.flushHeaders();
      origin.on('error', () => res.destroy());
      origin.pipe(res);
      res.once('close', () => origin.destroy());
    });
    upstream.setTimeout(60_000, () => upstream.destroy());
    upstream.on('error', () => {
      if (res.destroyed) return;
      if (res.headersSent) res.destroy();
      else { operation('origin_unavailable'); end(res, 503); }
    });
    res.once('close', () => upstream.destroy());
    req.on('error', () => upstream.destroy());
    req.pipe(upstream);
  });
  edge.maxConnections = 256;
  return edge;
}
