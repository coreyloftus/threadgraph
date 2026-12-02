import { Database, type Connection, type ParamValue } from "@relate/relate";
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
export class RelateStore {
  private readonly db: Database;
  private closing?: Promise<void>;
  private reads = new Set<Promise<unknown>>();
  private tail: Promise<void> = Promise.resolve();
  constructor(path = config.dbPath) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = Database.open(path);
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
    return this.withWriteLock(async () => {
      const c = this.db.connect();
      try {
        c.begin();
        const value = await fn(c);
        if (options.rollback) c.rollback();
        else c.commit();
        return value;
      } catch (e) {
        c.rollback();
        throw e;
      } finally {
        disconnect(handle(c));
      }
    });
  }
  async runQuery<T = Record<string, unknown>>(
    cypher: string,
    params: Params = {},
    options: { write?: boolean } = {},
  ) {
    const run = async () => {
      const c = this.db.connect();
      try {
        const result = await c.queryAsync(cypher, params);
        const { counters, elapsedMs, parseMs, planMs, executeMs } =
          result.consume();
        return {
          rows: normalize(result.rows) as T[],
          stats: counters,
          elapsedMs,
          parseMs,
          planMs,
          executeMs,
          cypher,
        };
      } finally {
        disconnect(handle(c));
      }
    };
    if (this.closing) throw new Error("Relate store is closed");
    if (options.write) return this.withWriteLock(run);
    const read = run();
    this.reads.add(read);
    try {
      return await read;
    } finally {
      this.reads.delete(read);
    }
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
