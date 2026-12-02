import {
  Database,
  type Connection,
  type Result,
  type ParamValue,
} from "@relate/relate";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { config } from "../config.js";
import koffi from "koffi";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const libraryName =
  process.platform === "darwin"
    ? "librelate_ffi.dylib"
    : process.platform === "win32"
      ? "relate_ffi.dll"
      : "librelate_ffi.so";
// Relate 1.5.0 exposes its ABI v2 handles but omits the two close methods from its JS wrapper.
const library = koffi.load(
  process.env.RELATE_LIB ??
    require.resolve(
      `@relate/relate-${process.platform}-${process.arch}/lib/${libraryName}`,
    ),
);
const disconnect = library.func("int relate_disconnect(void *conn)");
const closeDatabase = library.func("int relate_database_close(void *db)");
function handle(wrapper: unknown) {
  return (wrapper as { handle: unknown }).handle;
}
export type Params = Record<string, ParamValue>;
export function normalize(value: unknown): unknown {
  if (typeof value === "bigint")
    return Number.isSafeInteger(Number(value))
      ? Number(value)
      : value.toString();
  if (Array.isArray(value)) return value.map(normalize);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, normalize(item)]),
    );
  return value;
}
export const newMetrics = () => ({
  elapsedMs: 0,
  parseMs: 0,
  planMs: 0,
  executeMs: 0,
  queries: 0,
});
export function measured(c: Connection, engineMetrics = newMetrics()) {
  function record(result: Result) {
    const summary = result.consume();
    for (const key of ["elapsedMs", "parseMs", "planMs", "executeMs"] as const)
      engineMetrics[key] += summary[key];
    engineMetrics.queries++;
    return result;
  }
  return {
    engineMetrics,
    query: (q: string, params?: Params) => record(c.query(q, params)),
    queryAsync: async (q: string, params?: Params) =>
      record(await c.queryAsync(q, params)),
  };
}
export type QuerySession = ReturnType<typeof measured>;
export class RelateStore {
  private readonly db: Database;
  private closing?: Promise<void>;
  private reads = new Set<Promise<unknown>>();
  private tail: Promise<void> = Promise.resolve();
  constructor(path = config.dbPath, options?: { readOnly?: boolean }) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = Database.open(path, options);
  }
  withWriteLock<T>(fn: () => T | Promise<T>): Promise<T> {
    if (this.closing)
      return Promise.reject(new Error("Relate store is closed"));
    const work = this.tail.then(fn);
    this.tail = work.then(
      () => {},
      () => {},
    );
    return work;
  }
  transaction<T>(
    fn: (c: Connection) => T | Promise<T>,
    options: { rollback?: boolean } = {},
  ) {
    return this.withWriteLock(() =>
      this.connected((c) => this.inTransaction(c, fn, options.rollback)),
    );
  }
  private async inTransaction<T>(
    c: Connection,
    fn: (c: Connection) => T | Promise<T>,
    rollback = false,
  ) {
    c.begin();
    try {
      const value = await fn(c);
      if (rollback) c.rollback();
      else c.commit();
      return value;
    } catch (error) {
      try {
        c.rollback();
      } catch {
        /* Preserve the original failure. */
      }
      throw error;
    }
  }
  private async connected<T>(fn: (c: Connection) => T | Promise<T>) {
    const c = this.db.connect();
    try {
      return normalize(await fn(c)) as T;
    } finally {
      disconnect(handle(c));
    }
  }
  async read<T>(fn: (c: Connection) => T | Promise<T>) {
    if (this.closing) throw new Error("Relate store is closed");
    const read = this.connected((c) => this.inTransaction(c, fn));
    this.reads.add(read);
    try {
      return await read;
    } finally {
      this.reads.delete(read);
    }
  }
  runQuery<T = Record<string, unknown>>(
    cypher: string,
    params: Params = {},
    options: { write?: boolean } = {},
  ) {
    const run = async (c: Connection) => {
      const result = await c.queryAsync(cypher, params);
      const {
        counters: stats,
        elapsedMs,
        parseMs,
        planMs,
        executeMs,
      } = result.consume();
      return {
        rows: result.rows as T[],
        stats,
        elapsedMs,
        parseMs,
        planMs,
        executeMs,
        cypher,
      };
    };
    return options.write
      ? this.withWriteLock(() => this.connected(run))
      : this.read(run);
  }
  close() {
    return (this.closing ??= Promise.allSettled([
      this.tail,
      ...this.reads,
    ]).then(() => {
      if (closeDatabase(handle(this.db)) !== 0)
        throw new Error("Failed to close Relate database");
    }));
  }
}
let singleton: RelateStore | undefined;
export const getStore = () => (singleton ??= new RelateStore());
export const runQuery = <T = Record<string, unknown>>(
  cypher: string,
  params: Params = {},
  options: { write?: boolean } = {},
) => getStore().runQuery<T>(cypher, params, options);
export const withWriteLock = <T>(fn: () => Promise<T> | T) =>
  getStore().withWriteLock(fn);
