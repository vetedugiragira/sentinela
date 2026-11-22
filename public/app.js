import { $, escape as e, date, api, toast, session, download, bindErrors } from './ui.js';
let data = { monitors: [], incidents: [] }, loading = false;
const status = m => m.paused ? 'paused' : m.last?.status || 'pending';
const label = { up: 'Disponível', down: 'Indisponível', paused: 'Pausado', pending: 'Aguardando' };
const tone = { up: 'good', down: 'bad', paused: '', pending: 'warn' };
const badge = m => `<span class="badge ${tone[status(m)]}">${label[status(m)]}</span>`;
function render() {
    const ms = data.monitors, active = ms.filter(m => !m.paused), up = active.filter(m => status(m) === 'up').length, down = active.filter(m => status(m) === 'down').length, latencies = active.filter(m => m.average !== null);
    $('#metrics').innerHTML = [['Monitores ativos', active.length, `${ms.filter(m => m.paused).length} pausados`], ['Disponíveis agora', up, 'Respostas HTTP válidas'], ['Incidentes abertos', data.incidents.filter(i => !i.resolved_at).length, `${down} monitores indisponíveis`], ['Resposta média · 24h', latencies.length ? Math.round(latencies.reduce((a, m) => a + m.average, 0) / latencies.length) + ' ms' : '—', 'Média por monitor ativo']].map(([a, b, c]) => `<div class="metric"><small>${a}</small><strong>${b}</strong><span class="hint">${c}</span></div>`).join('');
    $('#count').textContent = ms.length + ' monitores';
    $('#empty').hidden = ms.length > 0;
    $('#demo-banner').hidden = !ms.some(m => m.name.endsWith('· demo'));
    const term = $('#search').value.toLowerCase(), filter = $('#filter').value;
    const filtered = ms.filter(m => (m.name + ' ' + m.url).toLowerCase().includes(term) && (filter === 'all' || status(m) === filter));
    $('#monitors').innerHTML = filtered.map(m => `<tr><td><strong>${e(m.name)}</strong><small>${e(m.url)}</small></td><td>${badge(m)}</td><td><strong>${m.uptime === null ? '—' : m.uptime.toLocaleString('pt-BR') + '%'}</strong><small>${m.average === null ? 'Sem amostras' : m.average + ' ms em média'}</small></td><td><div class="spark" aria-label="${m.recent.length} verificações">${m.recent.map(c => `<i class="${c.status === 'down' ? 'down' : ''}" title="${e(date(c.created_at))} · HTTP ${c.code || 'erro'}"></i>`).join('')}</div></td><td>${e(date(m.last?.created_at))}<small>A cada ${m.interval_minutes} min</small></td><td><div class="row-actions"><button data-check="${m.id}" ${m.paused || data.running.includes(m.id) ? 'disabled' : ''}>Verificar</button><button data-pause="${m.id}" data-paused="${m.paused}">${m.paused ? 'Retomar' : 'Pausar'}</button></div></td></tr>`).join('') + (ms.length && !filtered.length ? '<tr><td colspan="6" class="empty">Nenhum monitor corresponde aos filtros.</td></tr>' : '');
    $('#recent').innerHTML = data.incidents.slice(0, 4).map(i => `<div class="item-line"><div><strong>${e(i.name)}</strong><p>${e(i.reason)}</p><small class="muted">${e(date(i.started_at))}</small></div><span class="badge ${i.resolved_at ? 'good' : 'bad'}">${i.resolved_at ? 'Resolvido' : 'Aberto'}</span></div>`).join('') || '<p>Nenhum incidente registrado.</p>';
    $('#incident-rows').innerHTML = data.incidents.map(i => `<tr><td>${e(i.name)}</td><td>${e(i.reason)}</td><td>${date(i.started_at)}</td><td>${i.resolved_at ? date(i.resolved_at) : 'Em andamento'}</td><td><span class="badge ${i.resolved_at ? 'good' : 'bad'}">${i.resolved_at ? 'Resolvido' : 'Aberto'}</span></td></tr>`).join('') || '<tr><td colspan="5" class="empty">Nenhum incidente registrado.</td></tr>';
    $('#sync').textContent = 'Atualizado às ' + new Date().toLocaleTimeString('pt-BR');
}
async function load() { if (loading)
    return; loading = true; try {
    data = await api('state');
    render();
}
finally {
    loading = false;
} }
bindErrors();
$('#search').oninput = render;
$('#filter').onchange = render;
$('#refresh').onclick = load;
$('#add').onclick = () => $('#monitor-dialog').showModal();
$('#export').onclick = () => download('export');
$('#monitor-form').onsubmit = async (ev) => { ev.preventDefault(); $('#save').disabled = true; try {
    await api('monitors', 'POST', { name: $('#name').value, url: $('#url').value, interval: Number($('#interval').value) });
    $('#monitor-dialog').close();
    ev.target.reset();
    toast('Monitor criado. A primeira verificação será automática.');
    await load();
}
finally {
    $('#save').disabled = false;
} };
$('#demo').onclick = async () => { await api('demo', 'POST', {}); toast('Demonstração carregada. Os monitores estão pausados.'); await load(); };
$('#monitors').onclick = async (ev) => { const b = ev.target.closest('button'); if (!b)
    return; b.disabled = true; try {
    if (b.dataset.check) {
        const r = await api(`monitors/${b.dataset.check}/check`, 'POST', {});
        toast(r.checked ? 'Verificação concluída.' : 'Verificação recente ou em andamento. Aguarde 15 segundos.');
    }
    if (b.dataset.pause)
        await api(`monitors/${b.dataset.pause}/pause`, 'POST', { paused: b.dataset.paused === '0' });
    await load();
}
finally {
    b.disabled = false;
} };
document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { document.querySelectorAll('[data-tab]').forEach(x => x.classList.toggle('active', x === b)); $('#overview').hidden = b.dataset.tab !== 'overview'; $('#incidents').hidden = b.dataset.tab !== 'incidents'; });
await session(load);
setInterval(() => { if ($('#login').hidden && !document.hidden)
    load().catch(err => toast(err.message, true)); }, 15000);
