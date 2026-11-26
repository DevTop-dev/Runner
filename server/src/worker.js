import { DurableObject } from 'cloudflare:workers';
import { createApp } from './core.js';

export class RunnerDB extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const sql = ctx.storage.sql;
    const db = {
      all: (q, ...a) => sql.exec(q, ...a).toArray(),
      get: (q, ...a) => sql.exec(q, ...a).toArray()[0],
      run: (q, ...a) => { sql.exec(q, ...a).toArray(); },
      tx: (fn) => ctx.storage.transactionSync(fn),
    };
    this.app = createApp(db, env);
  }
  fetch(request) { return this.app.handle(request); }
  tick() { return this.app.closeDueQuests(); }
}

const stub = (env) => env.DB.get(env.DB.idFromName('main'));

// A web/ mappa fájljait a Cloudflare közvetlenül szolgálja ki; ide csak az /api/ és a /j/ kérések jutnak.
export default {
  fetch: (request, env) => stub(env).fetch(request),
  scheduled: (_event, env, ctx) => ctx.waitUntil(stub(env).tick()),
};
