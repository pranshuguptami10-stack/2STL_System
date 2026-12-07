import 'server-only'
import postgres, { type Sql } from 'postgres'
import { drizzle } from 'drizzle-orm/postgres-js'
import * as schema from '../src/db/schema'

const globalForDatabase = globalThis as typeof globalThis & { postgresClient?: Sql }

function createPostgresClient() {
  const connectionString = process.env.DATABASE_URL
  if (!connectionString) throw new Error('DATABASE_URL is required to connect to PostgreSQL.')
  return postgres(connectionString, {
    max: process.env.NODE_ENV === 'production' ? 10 : 1,
    prepare: false,
  })
}

const client = globalForDatabase.postgresClient ?? createPostgresClient()
if (process.env.NODE_ENV !== 'production') globalForDatabase.postgresClient = client

export const db = drizzle(client, { schema })
export type Database = typeof db
