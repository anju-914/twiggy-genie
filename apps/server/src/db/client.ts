import pg from 'pg';
import { PGlite } from '@electric-sql/pglite';

export interface Db {
  query<T = any>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  exec(sql: string): Promise<unknown>;
  close(): Promise<void>;
}

// Real Postgres when a URL is given, otherwise in-process PGlite (dev and tests).
export function createDb(url?: string, dir?: string): Db {
  if (url) {
    const pool = new pg.Pool({ connectionString: url });
    return { query: (s, p) => pool.query(s, p) as any, exec: (s) => pool.query(s), close: () => pool.end() };
  }
  const lite = new PGlite(dir);
  return { query: (s, p) => lite.query(s, p as any[]) as any, exec: (s) => lite.exec(s), close: () => lite.close() };
}
