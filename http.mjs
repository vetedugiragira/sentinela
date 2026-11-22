import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
export class HttpError extends Error {
    constructor(status, message) { super(message); this.status = status; }
}
export const fail = (message, status = 400) => { throw new HttpError(status, message); };
export const text = (value, max = 160) => { if (typeof value !== 'string' || !value.trim() || value.trim().length > max)
    fail(`Informe um texto entre 1 e ${max} caracteres.`); return value.trim(); };
export const integer = (value, min = 0, max = 1e9) => { if (!Number.isSafeInteger(value) || value < min || value > max)
    fail(`Informe um número inteiro entre ${min} e ${max}.`); return value; };
export const json = (res, status, value) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(value)); };
export async function body(req) { let raw = ''; for await (const part of req) {
    raw += part;
    if (Buffer.byteLength(raw) > 131072)
        fail('Requisição muito grande.', 413);
} try {
    const value = JSON.parse(raw || '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('invalid-body');
    return value;
}
catch {
    fail('JSON inválido.');
} }
export function transaction(db, fn) { db.exec('BEGIN IMMEDIATE'); try {
    const value = fn();
    db.exec('COMMIT');
    return value;
}
catch (e) {
    db.exec('ROLLBACK');
    throw e;
} }
export function csv(res, filename, rows) { const cell = v => '"' + String(v ?? '').replaceAll('"', '""').replace(/^[=+@\-\t\r]/, "'$&") + '"'; res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${filename}"` }); res.end('\uFEFF' + rows.map(r => r.map(cell).join(';')).join('\r\n')); }
export function createApp({ publicDir, route, name, password = process.env.APP_PASSWORD || '', secret = process.env.SESSION_SECRET || randomBytes(32).toString('hex') }) {
    const attempts = new Map();
    const hash = v => createHash('sha256').update(v).digest();
    const sign = v => createHmac('sha256', secret).update(v).digest('hex');
    const authenticated = req => { if (!password)
        return true; const raw = (req.headers.cookie || '').split(';').find(v => v.trim().startsWith('session='))?.trim().slice(8) || ''; const [expiry, signature] = raw.split('.'); return /^\d+$/.test(expiry || '') && Number(expiry) > Date.now() && signature?.length === 64 && timingSafeEqual(Buffer.from(signature), Buffer.from(sign(expiry))); };
    const server = http.createServer(async (req, res) => {
        try {
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.setHeader('Referrer-Policy', 'no-referrer');
            res.setHeader('X-Frame-Options', 'DENY');
            res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
            const url = new URL(req.url, 'http://localhost');
            const requestHost = new URL('http://' + (req.headers.host || 'localhost')).hostname;
            if (!password && !['127.0.0.1', 'localhost', '[::1]'].includes(requestHost))
                fail('Acesso sem senha permitido apenas pelo endereço local.', 403);
            if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers.origin) {
                let origin;
                try {
                    origin = new URL(req.headers.origin);
                }
                catch {
                    fail('Origem inválida.', 403);
                }
                if (origin.host !== req.headers.host)
                    fail('Origem não permitida.', 403);
            }
            if (url.pathname === '/api/session' && req.method === 'GET')
                return json(res, 200, { authenticated: authenticated(req), protected: !!password, name });
            if (url.pathname === '/api/session' && req.method === 'POST') {
                const key = req.socket.remoteAddress, now = Date.now();
                let rate = attempts.get(key);
                if (!rate || rate.until < now) {
                    rate = { count: 0, until: now + 900000 };
                    attempts.set(key, rate);
                }
                if (rate.count >= 5)
                    fail('Muitas tentativas. Aguarde 15 minutos.', 429);
                const data = await body(req);
                if (password && !timingSafeEqual(hash(String(data.password || '')), hash(password))) {
                    rate.count++;
                    fail('Senha incorreta.', 401);
                }
                attempts.delete(key);
                const expiry = String(now + 8 * 3600000);
                res.setHeader('Set-Cookie', `session=${expiry}.${sign(expiry)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${process.env.COOKIE_SECURE === 'true' ? '; Secure' : ''}`);
                return json(res, 200, { ok: true });
            }
            if (url.pathname === '/api/session' && req.method === 'DELETE') {
                res.setHeader('Set-Cookie', 'session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
                return json(res, 200, { ok: true });
            }
            if (url.pathname.startsWith('/api/')) {
                if (!authenticated(req))
                    fail('Entre para continuar.', 401);
                await route(req, res, url);
                if (!res.writableEnded)
                    fail('Rota não encontrada.', 404);
                return;
            }
            if (req.method !== 'GET' && req.method !== 'HEAD')
                fail('Método não permitido.', 405);
            const path = resolve(publicDir, '.' + decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
            if (path !== resolve(publicDir) && !path.startsWith(resolve(publicDir) + sep))
                fail('Acesso inválido.', 403);
            let data;
            try {
                data = await readFile(path);
            }
            catch {
                fail('Arquivo não encontrado.', 404);
            }
            res.writeHead(200, { 'Content-Type': ({ '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' }[extname(path)] || 'application/octet-stream'), 'Cache-Control': 'no-cache' });
            res.end(req.method === 'HEAD' ? undefined : data);
        }
        catch (e) {
            if (!res.headersSent)
                json(res, e.status || 500, { error: e.status ? e.message : 'Não foi possível concluir a operação.' });
            else
                res.end();
            if (!e.status)
                console.error(e);
        }
    });
    return server;
}
export function listen(server, defaultPort) { const host = process.env.HOST || '127.0.0.1'; if (!['127.0.0.1', 'localhost', '::1'].includes(host) && !process.env.APP_PASSWORD)
    throw new Error('Configure APP_PASSWORD antes de expor o servidor na rede.'); const port = Number(process.env.PORT || defaultPort); server.listen(port, host, () => console.log(`Aplicação disponível em http://${host}:${server.address().port}`)); return server; }
