import { request as inject } from '../test-support.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { publicAddress, resolveTarget, checkUrl, normalizeUrl } from '../checker.mjs';
import { openStore, recordCheck } from '../store.mjs';
import { createSentinela } from '../server.mjs';
import { createApp, json } from '../http.mjs';
test('bloqueia IPv4 e IPv6 privados, reservados e mapeados', () => { for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.4.2', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '::1', 'fc00::1', 'fe80::1', '::ffff:127.0.0.1', '2001:db8::1'])
    assert.equal(publicAddress(ip), false, ip); assert.equal(publicAddress('8.8.8.8'), true); assert.equal(publicAddress('2606:4700:4700::1111'), true); });
test('DNS com qualquer resposta privada é rejeitado', async () => { await assert.rejects(resolveTarget('https://example.com', async () => [{ address: '8.8.8.8', family: 4 }, { address: '127.0.0.1', family: 4 }]), /públicos/); assert.throws(() => normalizeUrl('file:///etc/passwd')); assert.throws(() => normalizeUrl('https://user:password@example.com')); assert.throws(() => normalizeUrl('http://example.com:8000')); });
test('classifica HTTP, erro de rede e limite de redirecionamentos', async () => { assert.equal((await checkUrl('https://example.com', { request: async () => ({ code: 200 }) })).status, 'up'); assert.equal((await checkUrl('https://example.com', { request: async () => ({ code: 503 }) })).status, 'down'); assert.match((await checkUrl('https://example.com', { request: async () => { throw Error('timeout'); } })).error, /timeout/); assert.match((await checkUrl('https://example.com', { request: async () => ({ code: 302, location: '/again' }) })).error, /redirecionamentos/); });
test('um incidente por queda; recuperação fecha o incidente', () => { const db = openStore(':memory:'); db.prepare('INSERT INTO monitors(name,url,interval_minutes,created_at) VALUES (?,?,?,?)').run('Teste', 'https://example.com', 5, Date.now()); const t = Date.now(); recordCheck(db, 1, { status: 'down', code: 500, latency: 50, error: 'HTTP 500' }, t); recordCheck(db, 1, { status: 'down', code: 500, latency: 60, error: 'HTTP 500' }, t + 1000); assert.equal(db.prepare('SELECT count(*) n FROM incidents').get().n, 1); recordCheck(db, 1, { status: 'up', code: 200, latency: 50, error: null }, t + 2000); assert.equal(db.prepare('SELECT resolved_at FROM incidents').get().resolved_at, t + 2000); db.close(); });
test('API cria monitor e agenda verificação sem depender da internet', async () => { let time = Date.now(), calls = 0; const app = createSentinela({ database: ':memory:', scheduler: false, clock: () => time, validateTarget: async () => { }, checker: async () => { calls++; return { status: 'up', code: 200, latency: 80, error: null }; } }); await new Promise(r => app.server.listen(0, '127.0.0.1', r)); const base = 'http://127.0.0.1:' + app.server.address().port; const fetch = (url, options) => inject(app.server, url, options); try {
    let r = await fetch(base + '/api/monitors', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Teste', url: 'https://example.com', interval: 5 }) });
    assert.equal(r.status, 201);
    await app.due();
    assert.equal(calls, 1);
    await app.due();
    assert.equal(calls, 1);
    time += 300001;
    await app.due();
    assert.equal(calls, 2);
    r = await fetch(base + '/api/state');
    const state = await r.json();
    assert.equal(state.monitors[0].uptime, 100);
    r = await fetch(base + '/api/monitors/1/pause', { method: 'POST', body: JSON.stringify({ paused: true }) });
    assert.equal(r.status, 200);
    time += 300001;
    await app.due();
    assert.equal(calls, 2);
}
finally {
    await new Promise(r => app.server.close(r));
} });
test('login protege API, rejeita origem externa e limita tentativas', async () => { const server = createApp({ publicDir: '.', name: 'Teste', password: 'senha-de-teste', route: async (req, res) => json(res, 200, { ok: true }) }); await new Promise(r => server.listen(0, '127.0.0.1', r)); const base = 'http://127.0.0.1:' + server.address().port; const fetch = (url, options) => inject(server, url, options); try {
    assert.equal((await fetch(base + '/api/state')).status, 401);
    const login = await fetch(base + '/api/session', { method: 'POST', body: JSON.stringify({ password: 'senha-de-teste' }) });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    assert.equal((await fetch(base + '/api/state', { headers: { cookie } })).status, 200);
    assert.equal((await fetch(base + '/api/state', { method: 'POST', headers: { cookie, Origin: 'https://outro.example' } })).status, 403);
    for (let i = 0; i < 5; i++)
        assert.equal((await fetch(base + '/api/session', { method: 'POST', body: '{}' })).status, 401);
    assert.equal((await fetch(base + '/api/session', { method: 'POST', body: '{}' })).status, 429);
}
finally {
    await new Promise(r => server.close(r));
} });
