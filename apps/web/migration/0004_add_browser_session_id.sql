ALTER TABLE "job_records" ADD COLUMN "browser_session_id" text;
--> statement-breakpoint
CREATE INDEX "job_records_browser_session_created_at_idx" ON "job_records" USING btree ("browser_session_id", "created_at");
