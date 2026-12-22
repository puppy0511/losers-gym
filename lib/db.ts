import { SCHEMA } from "./schema.ts";

export interface Q {
  <T = Record<string, any>>(text: string, params?: unknown[]): Promise<T[]>;
}
export interface Db {
  q: Q;
  tx: <T>(fn: (q: Q) => Promise<T>) => Promise<T>;
  close: () => Promise<void>;
}

/** Eingebettetes Postgres: für lokal und Tests. Ohne Ordner nur im Arbeitsspeicher. */
export async function openLocal(dir?: string): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  if (dir) (await import("node:fs")).mkdirSync(dir, { recursive: true });
  const pg = dir ? new PGlite(dir) : new PGlite();
  await pg.exec(SCHEMA);
  return {
    q: async (text, params = []) => (await pg.query(text, params as any[])).rows as any,
    tx: (fn) => pg.transaction((t) => fn(async (text, params = []) => (await t.query(text, params as any[])).rows as any)) as any,
    close: () => pg.close(),
  };
}

/** Echtes Postgres (z. B. Supabase) über DATABASE_URL. */
export async function openRemote(url: string): Promise<Db> {
  const { default: postgres } = await import("postgres");
  // prepare: false ist nötig für den Verbindungs-Pooler von Supabase.
  const plain = /sslmode=disable/.test(url);
  // Neon hängt channel_binding an, das der Treiber sonst als Serverparameter mitschickt.
  const address = new URL(url);
  address.searchParams.delete("channel_binding");
  const sql = postgres(address.toString(), { prepare: false, max: 3, idle_timeout: 20, onnotice: () => {}, ...(plain ? {} : { ssl: "require" as const }) });
  await sql.begin(async (t) => {
    await t.unsafe("select pg_advisory_xact_lock(7201)");
    await t.unsafe(SCHEMA);
  });
  return {
    q: async (text, params = []) => [...(await sql.unsafe(text, params as any[]))] as any,
    tx: (fn) => sql.begin((t) => fn(async (text, params = []) => [...(await t.unsafe(text, params as any[]))] as any)) as any,
    close: () => sql.end(),
  };
}

const store = globalThis as unknown as { __db?: Promise<Db> };

export function db(): Promise<Db> {
  if (!store.__db) {
    const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    if (!url && process.env.VERCEL) throw new Error("DATABASE_URL fehlt.");
    store.__db = url ? openRemote(url) : openLocal((process.env.DATA_DIR || ".data/app") + "/pg");
    store.__db.catch(() => { store.__db = undefined; });
  }
  return store.__db;
}
