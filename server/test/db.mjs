import { DatabaseSync } from 'node:sqlite';
export function memoryDb() {
  const s = new DatabaseSync(':memory:');
  return {
    all: (q, ...a) => s.prepare(q).all(...a),
    get: (q, ...a) => s.prepare(q).get(...a),
    run: (q, ...a) => { s.prepare(q).run(...a); },
    tx: (fn) => { s.exec('BEGIN'); try { const r = fn(); s.exec('COMMIT'); return r; } catch (e) { s.exec('ROLLBACK'); throw e; } },
  };
}
