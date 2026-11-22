import { DatabaseSync } from 'node:sqlite';
import { transaction } from './http.mjs';
export function openStore(path) {
    const db = new DatabaseSync(path);
    db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS monitors(id INTEGER PRIMARY KEY,name TEXT NOT NULL,url TEXT NOT NULL UNIQUE,interval_minutes INTEGER NOT NULL,paused INTEGER NOT NULL DEFAULT 0,created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS checks(id INTEGER PRIMARY KEY,monitor_id INTEGER NOT NULL REFERENCES monitors(id),status TEXT NOT NULL,code INTEGER,latency INTEGER NOT NULL,error TEXT,created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS check_lookup ON checks(monitor_id,created_at);
CREATE TABLE IF NOT EXISTS incidents(id INTEGER PRIMARY KEY,monitor_id INTEGER NOT NULL REFERENCES monitors(id),started_at INTEGER NOT NULL,resolved_at INTEGER,reason TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS one_open_incident ON incidents(monitor_id) WHERE resolved_at IS NULL;`);
    return db;
}
export function recordCheck(db, id, result, at = Date.now()) { return transaction(db, () => { db.prepare('INSERT INTO checks(monitor_id,status,code,latency,error,created_at) VALUES (?,?,?,?,?,?)').run(id, result.status, result.code, result.latency, result.error, at); const open = db.prepare('SELECT id FROM incidents WHERE monitor_id=? AND resolved_at IS NULL').get(id); if (result.status === 'down' && !open)
    db.prepare('INSERT INTO incidents(monitor_id,started_at,reason) VALUES (?,?,?)').run(id, at, result.error || 'Site indisponível'); if (result.status === 'up' && open)
    db.prepare('UPDATE incidents SET resolved_at=? WHERE id=?').run(at, open.id); db.prepare('DELETE FROM checks WHERE created_at<?').run(at - 30 * 86400000); }); }
export function snapshot(db) { const monitors = db.prepare('SELECT * FROM monitors ORDER BY id DESC').all().map(m => { const recent = db.prepare('SELECT * FROM checks WHERE monitor_id=? ORDER BY id DESC LIMIT 30').all(m.id); const stats = db.prepare("SELECT count(*) total,sum(CASE WHEN status='up' THEN 1 ELSE 0 END) up,avg(latency) latency FROM checks WHERE monitor_id=? AND created_at>?").get(m.id, Date.now() - 86400000); return { ...m, last: recent[0] || null, recent: recent.reverse(), uptime: stats.total ? Math.round(stats.up / stats.total * 10000) / 100 : null, average: stats.total ? Math.round(stats.latency) : null }; }); const incidents = db.prepare('SELECT i.*,m.name,m.url FROM incidents i JOIN monitors m ON m.id=i.monitor_id ORDER BY i.id DESC LIMIT 100').all(); return { monitors, incidents, now: Date.now() }; }
