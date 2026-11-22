import { lookup } from 'node:dns/promises';
import { isIP, BlockList } from 'node:net';
import http from 'node:http';
import https from 'node:https';
const blocked4 = new BlockList(), blocked6 = new BlockList();
for (const [ip, prefix] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]])
    blocked4.addSubnet(ip, prefix, 'ipv4');
for (const [ip, prefix] of [['::', 96], ['::ffff:0:0', 96], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['100::', 64], ['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]])
    blocked6.addSubnet(ip, prefix, 'ipv6');
export function publicAddress(address) { const family = isIP(address); return family === 4 ? !blocked4.check(address, 'ipv4') : family === 6 && !blocked6.check(address, 'ipv6') && (address.startsWith('2') || address.startsWith('3')); }
export function normalizeUrl(value) { let url; try {
    url = new URL(String(value));
}
catch {
    throw new Error('Informe uma URL completa, como https://exemplo.com.');
} if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash || url.href.length > 2048)
    throw new Error('Use HTTP ou HTTPS, sem credenciais ou fragmentos.'); if (url.port && !['80', '443'].includes(url.port))
    throw new Error('Somente as portas 80 e 443 são permitidas.'); return url.href; }
export async function resolveTarget(value, resolver = lookup) { const url = new URL(normalizeUrl(value)); const host = url.hostname.replace(/^\[|\]$/g, ''); if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local'))
    throw new Error('Endereços locais não são permitidos.'); const addresses = isIP(host) ? [{ address: host, family: isIP(host) }] : await resolver(host, { all: true, verbatim: true }); if (!addresses.length || addresses.some(v => !publicAddress(v.address)))
    throw new Error('O destino precisa usar apenas endereços IP públicos.'); return { url, address: addresses[0] }; }
async function requestOnce(value) {
    const { url, address } = await resolveTarget(value);
    return new Promise((resolve, reject) => {
        const transport = url.protocol === 'https:' ? https : http;
        const req = transport.request(url, { method: 'GET', headers: { 'User-Agent': 'Sentinela/1.0 (availability monitor)', 'Accept': 'text/html,*/*;q=0.8' }, lookup: (_host, options, callback) => options?.all ? callback(null, [address]) : callback(null, address.address, address.family) }, res => { const result = { code: res.statusCode, location: res.headers.location }; res.destroy(); resolve(result); });
        const timer = setTimeout(() => req.destroy(new Error('Tempo limite de 10 segundos excedido.')), 10000);
        req.once('close', () => clearTimeout(timer));
        req.once('error', reject);
        req.end();
    });
}
export async function checkUrl(value, { request = requestOnce, now = Date.now } = {}) { const start = now(); let target = value; try {
    for (let i = 0; i < 4; i++) {
        const r = await request(target);
        if ([301, 302, 303, 307, 308].includes(r.code) && r.location) {
            if (i === 3)
                throw new Error('Limite de redirecionamentos excedido.');
            target = normalizeUrl(new URL(r.location, target).href);
            continue;
        }
        return { status: r.code >= 200 && r.code < 400 ? 'up' : 'down', code: r.code, latency: Math.max(0, now() - start), error: r.code >= 400 ? `HTTP ${r.code}` : null };
    }
    throw new Error('Resposta inválida.');
}
catch (e) {
    return { status: 'down', code: null, latency: Math.max(0, now() - start), error: String(e.message).slice(0, 240) };
} }
