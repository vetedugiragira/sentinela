import { mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createApp, listen, body, json, text, integer, fail, csv } from './http.mjs';
import { normalizeUrl, resolveTarget, checkUrl } from './checker.mjs';
import { openStore, recordCheck, snapshot } from './store.mjs';
const here = dirname(fileURLToPath(import.meta.url));
export function createSentinela({ database, checker = checkUrl, validateTarget = resolveTarget, clock = Date.now, scheduler = true } = {}) {
    const directory = resolve(process.env.DATA_DIR || resolve(here, 'data'));
    if (!database)
        mkdirSync(directory, { recursive: true });
    const db = openStore(database || resolve(directory, 'sentinela.sqlite'));
    const running = new Set();
    const check = async (id) => { const m = db.prepare('SELECT * FROM monitors WHERE id=?').get(id); if (!m)
        fail('Monitor não encontrado.', 404); if (m.paused)
        fail('Retome o monitor antes de verificar.'); if (running.has(id))
        return false; const last = db.prepare('SELECT created_at FROM checks WHERE monitor_id=? ORDER BY id DESC LIMIT 1').get(id); if (last && clock() - last.created_at < 15000)
        return false; running.add(id); try {
        recordCheck(db, id, await checker(m.url), clock());
    }
    finally {
        running.delete(id);
    } return true; };
    async function due() { const ids = db.prepare('SELECT m.id FROM monitors m WHERE paused=0 AND NOT EXISTS (SELECT 1 FROM checks c WHERE c.monitor_id=m.id AND c.created_at>?)').all(clock() - 60000); for (let i = 0; i < ids.length; i += 3)
        await Promise.all(ids.slice(i, i + 3).map(async ({ id }) => { const m = db.prepare('SELECT * FROM monitors WHERE id=?').get(id); const last = db.prepare('SELECT created_at FROM checks WHERE monitor_id=? ORDER BY id DESC LIMIT 1').get(id); if (!last || clock() - last.created_at >= m.interval_minutes * 60000)
            try {
                await check(id);
            }
            catch (e) {
                console.error(e.message);
            } })); }
    const server = createApp({ publicDir: resolve(here, 'public'), name: 'Sentinela', route: async (req, res, url) => {
            if (req.method === 'GET' && url.pathname === '/api/state')
                return json(res, 200, { ...snapshot(db), running: [...running] });
            if (req.method === 'POST' && url.pathname === '/api/monitors') {
                const b = await body(req);
                const name = text(b.name, 80), target = (() => { try {
                    return normalizeUrl(b.url);
                }
                catch (e) {
                    fail(e.message);
                } })(), interval = integer(b.interval, 1, 60);
                if (![1, 5, 15, 30, 60].includes(interval))
                    fail('Intervalo inválido.');
                if (db.prepare('SELECT count(*) n FROM monitors').get().n >= 30)
                    fail('Limite de 30 monitores atingido.');
                if (db.prepare('SELECT id FROM monitors WHERE url=?').get(target))
                    fail('Esta URL já está cadastrada.', 409);
                try {
                    await validateTarget(target);
                }
                catch (e) {
                    fail(e.message);
                }
                const id = Number(db.prepare('INSERT INTO monitors(name,url,interval_minutes,created_at) VALUES (?,?,?,?)').run(name, target, interval, clock()).lastInsertRowid);
                return json(res, 201, { id });
            }
            const match = url.pathname.match(/^\/api\/monitors\/(\d+)\/(check|pause)$/);
            if (match && req.method === 'POST') {
                const id = Number(match[1]);
                if (match[2] === 'check')
                    return json(res, 200, { checked: await check(id) });
                const b = await body(req);
                if (typeof b.paused !== 'boolean')
                    fail('Estado inválido.');
                const result = db.prepare('UPDATE monitors SET paused=? WHERE id=?').run(Number(b.paused), id);
                if (!result.changes)
                    fail('Monitor não encontrado.', 404);
                return json(res, 200, { ok: true });
            }
            if (req.method === 'GET' && url.pathname === '/api/export') {
                const data = db.prepare('SELECT m.name,m.url,c.* FROM checks c JOIN monitors m ON m.id=c.monitor_id ORDER BY c.id DESC LIMIT 10000').all();
                return csv(res, 'sentinela-verificacoes.csv', [['Monitor', 'URL', 'Estado', 'HTTP', 'Latência (ms)', 'Erro', 'Data UTC'], ...data.map(r => [r.name, r.url, r.status, r.code, r.latency, r.error, new Date(r.created_at).toISOString()])]);
            }
            if (req.method === 'POST' && url.pathname === '/api/demo') {
                if (db.prepare('SELECT count(*) n FROM monitors').get().n)
                    fail('A demonstração só pode ser carregada em uma instalação vazia.', 409);
                const samples = [['Loja Horizonte', 'https://loja.example.com/', false], ['API de pedidos', 'https://api.example.com/', true], ['Página institucional', 'https://www.example.com/', false]];
                for (const [name, target, down] of samples) {
                    const id = Number(db.prepare('INSERT INTO monitors(name,url,interval_minutes,paused,created_at) VALUES (?,?,5,1,?)').run(name + ' · demo', target, clock()).lastInsertRowid);
                    for (let j = 29; j >= 0; j--)
                        recordCheck(db, id, { status: down && j < 4 ? 'down' : 'up', code: down && j < 4 ? 503 : 200, latency: 120 + (j * 37) % 220, error: down && j < 4 ? 'HTTP 503 · exemplo simulado' : null }, clock() - j * 300000);
                }
                return json(res, 201, { ok: true });
            }
        } });
    const timer = scheduler ? setInterval(() => due().catch(console.error), 10000) : null;
    timer?.unref();
    server.on('close', () => { if (timer)
        clearInterval(timer); db.close(); });
    return { server, db, check, due };
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    const { server } = createSentinela();
    listen(server, 3100);
    for (const signal of ['SIGINT', 'SIGTERM'])
        process.on(signal, () => server.close(() => process.exit(0)));
}
