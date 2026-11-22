export const $ = s => document.querySelector(s);
export const escape = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const money = n => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(n / 100);
export const date = n => n ? new Date(n).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : 'Sem registros';
export function toast(message, bad = false) { const el = $('#toast'); el.textContent = message; el.classList.toggle('bad', bad); el.hidden = false; clearTimeout(el.timer); el.timer = setTimeout(() => el.hidden = true, 5000); }
export async function api(path, method = 'GET', data) { const r = await fetch('/api/' + path, { method, headers: data ? { 'Content-Type': 'application/json' } : {}, body: data ? JSON.stringify(data) : undefined }); const v = await r.json(); if (!r.ok) {
    if (r.status === 401)
        $('#login').hidden = false;
    throw new Error(v.error || 'Falha na operação.');
} return v; }
export async function session(load) { const s = await api('session'); $('#login').hidden = s.authenticated; $('#logout').hidden = !s.protected || !s.authenticated; if (s.authenticated)
    await load(); $('#login-form').onsubmit = async (e) => { e.preventDefault(); try {
    await api('session', 'POST', { password: $('#password').value });
    $('#password').value = '';
    $('#login').hidden = true;
    $('#logout').hidden = false;
    await load();
}
catch (err) {
    toast(err.message, true);
} }; $('#logout').onclick = async () => { await api('session', 'DELETE'); location.reload(); }; }
export function download(path) { const a = document.createElement('a'); a.href = '/api/' + path; a.click(); }
export function bindErrors() { window.addEventListener('unhandledrejection', e => { e.preventDefault(); toast(e.reason?.message || 'Falha na operação.', true); }); document.addEventListener('click', e => { const b = e.target.closest('[data-close]'); if (b)
    $(b.dataset.close).close(); }); }
