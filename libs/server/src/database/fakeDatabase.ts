import { vi } from "vitest";
import type { Knex } from "knex";

type AnyValues = Record<string, unknown>;
type InsertArgs = [values: AnyValues | AnyValues[], returning?: string | string[]];

class FakeDatabaseBuilder {
  private insertImpl: (...args: InsertArgs) => Promise<unknown> = () => Promise.resolve([1]);
  private updateImpl: (values: AnyValues) => Promise<unknown> = () => Promise.resolve(1);
  private selectRowsByTable: Map<string, unknown[]> = new Map();
  private defaultSelectRows: unknown[] = [];
  private deleteImpl: () => Promise<unknown> = () => Promise.resolve(1);
  private deleteReturningRows: unknown[] = [];

  insertResolves(value: unknown): this {
    this.insertImpl = () => Promise.resolve(value);
    return this;
  }

  insertRejects(error: Error): this {
    this.insertImpl = () => Promise.reject(error);
    return this;
  }

  updateResolves(rowsAffected: number): this {
    this.updateImpl = () => Promise.resolve(rowsAffected);
    return this;
  }

  updateRejects(error: Error): this {
    this.updateImpl = () => Promise.reject(error);
    return this;
  }

  /** Rows returned by SELECT, regardless of which table is queried. */
  selectResolves(rows: unknown[]): this {
    this.defaultSelectRows = rows;
    return this;
  }

  /**
   * Rows returned by SELECT for a specific table. Use this when the code under
   * test queries several tables in sequence and each one needs its own response
   */
  selectResolvesForTable(tableName: string, rows: unknown[]): this {
    this.selectRowsByTable.set(tableName, rows);
    return this;
  }

  deleteResolves(rowsAffected: number): this {
    this.deleteImpl = () => Promise.resolve(rowsAffected);
    return this;
  }

  /** Rows returned by a `.del().returning(...)` chain. */
  deleteReturning(rows: unknown[]): this {
    this.deleteReturningRows = rows;
    return this;
  }

  build() {
    const insertImpl = this.insertImpl;
    const updateImpl = this.updateImpl;
    const deleteImpl = this.deleteImpl;
    const deleteReturningRows = this.deleteReturningRows;
    const defaultRows = this.defaultSelectRows;
    const rowsByTable = this.selectRowsByTable;
    // SELECT response depends on the most recent table(...) call, so we track it here.
    let lastTable = "";

    const rowsForLastTable = () => rowsByTable.get(lastTable) ?? defaultRows;

    // Thenable that resolves to the SELECT rows for the current table, and
    // supports `.first()`, `.where()`, `.andWhere()`, `.update()`,
    // `.delete()`/`.del()` continuations.
    const buildWhereResult = () => {
      const rows = rowsForLastTable();
      const thenable: any = Promise.resolve(rows);
      thenable.first = () => Promise.resolve(rows[0]);
      thenable.where = where;
      thenable.andWhere = andWhere;
      thenable.orderBy = () => thenable;
      thenable.forShare = forShare;
      thenable.forUpdate = forUpdate;
      thenable.skipLocked = skipLocked;
      thenable.update = update;
      thenable.delete = deleteQuery;
      thenable.del = deleteQuery;
      return thenable;
    };

    const where = vi.fn((..._args: unknown[]) => buildWhereResult());

    // `.andWhere(...)` chains exactly like `.where(...)`; tracked separately so
    // tests can assert the extra predicate (e.g. the `date_expired` guard).
    const andWhere = vi.fn((..._args: unknown[]) => buildWhereResult());
    const forShare = vi.fn(() => buildWhereResult());
    const forUpdate = vi.fn(() => buildWhereResult());
    const skipLocked = vi.fn(() => buildWhereResult());

    // Tracks every whereIn call regardless of the chain (select vs delete).
    const whereIn = vi.fn();

    // Chains like `.where(...)` does, so `select().whereIn().where()` resolves too.
    const whereInForSelect = (column: string, values: unknown[]) => {
      whereIn(column, values);
      return buildWhereResult();
    };

    const whereInForDelete = (column: string, values: unknown[]) => {
      whereIn(column, values);
      return deleteImpl();
    };

    const deleteQuery = vi.fn(() => {
      const thenable: any = deleteImpl();
      thenable.where = where;
      thenable.whereIn = whereInForDelete;
      thenable.returning = () => Promise.resolve(deleteReturningRows);
      return thenable;
    });

    const insert = vi.fn((...args: InsertArgs) => {
      const thenable: any = insertImpl(...args);
      thenable.returning = () => thenable;
      thenable.onConflict = () => ({
        merge: () => thenable,
        ignore: () => thenable,
      });
      return thenable;
    });

    const update = vi.fn((values: AnyValues) => {
      const thenable: any = updateImpl(values);
      thenable.returning = () => thenable;
      thenable.where = (_criteria: AnyValues) => {
        const updateAfterWhere: any = updateImpl(values);
        updateAfterWhere.returning = () => updateAfterWhere;
        return updateAfterWhere;
      };
      return thenable;
    });

    const select = vi.fn((_columns: string | string[]) => ({
      where,
      whereRaw: where,
      whereIn: whereInForSelect,
    }));

    const table = vi.fn((tableName: string) => {
      lastTable = tableName;
      return { insert, where, whereIn, select, distinct: select, delete: deleteQuery, update };
    });
    // Knex SQL helpers used in predicates (e.g. `databaseConnection.fn.now()`).
    // Attached via a cast so `table`'s call-signature typing stays intact.
    const fnNow = vi.fn(() => "now()");
    (table as unknown as { fn: { now: typeof fnNow } }).fn = { now: fnNow };
    const knex = table as unknown as Knex;
    const trx = knex as Knex.Transaction;
    const transaction = vi.fn((callback: (connection: Knex.Transaction) => Promise<unknown>) =>
      callback(trx),
    );
    const raw = vi.fn((sql: string) => sql);
    Object.assign(knex, { raw, transaction });

    return {
      knex,
      table,
      insert,
      where,
      andWhere,
      whereIn,
      update,
      select,
      delete: deleteQuery,
      fnNow,
      forShare,
      skipLocked,
      transaction,
    };
  }
}

export function fakeDatabase(): FakeDatabaseBuilder {
  return new FakeDatabaseBuilder();
}
