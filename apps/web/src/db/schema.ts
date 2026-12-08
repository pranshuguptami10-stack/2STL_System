import { sql } from 'drizzle-orm'
import { check, index, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { jobPresets, jobStatuses, type JobAssets, type JobMetadata, type JobPreset, type JobRecord, type JobStatus } from '@image2print/shared'

export const jobStatusEnum = pgEnum('job_status', jobStatuses)
export const jobPresetEnum = pgEnum('job_preset', jobPresets)

export const jobRecords = pgTable('job_records', {
  id: uuid('id').defaultRandom().primaryKey(),
  status: jobStatusEnum('status').notNull().default('queued'),
  preset: jobPresetEnum('preset').notNull().default('3d_print'),
  assets: jsonb('assets').$type<JobAssets>().notNull().default(sql`'{}'::jsonb`),
  metadata: jsonb('metadata').$type<JobMetadata>(),
  browserSessionId: text('browser_session_id'),
  inputImageKey: text('input_image_key').notNull(),
  outputModelKey: text('output_model_key'),
  falRequestId: text('fal_request_id'),
  errorMessage: text('error_message'),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  completedAt: timestamp('completed_at', { withTimezone: true, mode: 'date' }),
}, (table) => [
  check('job_records_input_image_key_nonempty', sql`length(trim(${table.inputImageKey})) > 0`),
  check('job_records_completed_at_consistent', sql`(${table.status}::text in ('completed', 'ready')) = (${table.completedAt} is not null)`),
  check('job_records_completed_has_model', sql`${table.status} <> 'completed' or ${table.outputModelKey} is not null`),
  check('job_records_ready_has_glb', sql`${table.status}::text <> 'ready' or ${table.assets}->>'glbUrl' is not null`),
  check('job_records_failed_has_error', sql`${table.status} <> 'failed' or ${table.errorMessage} is not null`),
  index('job_records_status_created_at_idx').on(table.status, table.createdAt),
  index('job_records_browser_session_created_at_idx').on(table.browserSessionId, table.createdAt),
  uniqueIndex('job_records_fal_request_id_unique').on(table.falRequestId).where(sql`${table.falRequestId} is not null`),
])

export type DbJobRecord = typeof jobRecords.$inferSelect
export type NewDbJobRecord = typeof jobRecords.$inferInsert

type IsEqual<Left, Right> = (<Value>() => Value extends Left ? 1 : 2) extends (<Value>() => Value extends Right ? 1 : 2) ? true : false
type Assert<Condition extends true> = Condition
export type JobRecordSchemaMatchesShared = Assert<IsEqual<DbJobRecord, JobRecord>>
export type JobStatusSchemaMatchesShared = Assert<IsEqual<(typeof jobStatuses)[number], JobStatus>>
export type JobPresetSchemaMatchesShared = Assert<IsEqual<(typeof jobPresets)[number], JobPreset>>
