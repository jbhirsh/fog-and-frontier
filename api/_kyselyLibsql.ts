import type { Client, InValue } from '@libsql/client';
import {
  SqliteAdapter,
  SqliteIntrospector,
  SqliteQueryCompiler,
  type CompiledQuery,
  type DatabaseConnection,
  type Dialect,
  type Driver,
  type Kysely,
  type QueryResult,
} from 'kysely';

// Files in api/ that start with `_` are not exposed as routes by Vercel.
//
// A Kysely dialect over the app's libsql client (`db()` in _db.ts) for Better Auth.
// @libsql/kysely-libsql would bundle a second, older libsql client; this is the
// part we use. Better Auth has `transaction: false`, so none are offered;
// two-statement writes use db().batch in the API.

class LibsqlConnection implements DatabaseConnection {
  private readonly client: Client;

  constructor(client: Client) {
    this.client = client;
  }

  async executeQuery<R>(query: CompiledQuery): Promise<QueryResult<R>> {
    const rs = await this.client.execute({
      sql: query.sql,
      args: query.parameters as InValue[],
    });
    return {
      rows: rs.rows as R[],
      numAffectedRows: BigInt(rs.rowsAffected),
      insertId: rs.lastInsertRowid,
    };
  }

  streamQuery<R>(): AsyncIterableIterator<QueryResult<R>> {
    throw new Error('libsql dialect: streaming is not supported');
  }
}

const noTransactions = (): Promise<void> => Promise.reject(new Error('libsql dialect: transactions are not supported'));

class LibsqlDriver implements Driver {
  private readonly client: () => Client;

  constructor(client: () => Client) {
    this.client = client;
  }

  async init(): Promise<void> {}

  acquireConnection(): Promise<DatabaseConnection> {
    return Promise.resolve(new LibsqlConnection(this.client()));
  }

  beginTransaction = noTransactions;
  commitTransaction = noTransactions;
  rollbackTransaction = noTransactions;

  async releaseConnection(): Promise<void> {}

  async destroy(): Promise<void> {}
}

/** A Kysely dialect that runs every query on the client `client()` returns. */
export function libsqlDialect(client: () => Client): Dialect {
  return {
    createAdapter: () => new SqliteAdapter(),
    createDriver: () => new LibsqlDriver(client),
    createIntrospector: (db: Kysely<unknown>) => new SqliteIntrospector(db),
    createQueryCompiler: () => new SqliteQueryCompiler(),
  };
}
