ALTER TYPE "public"."job_status" ADD VALUE 'converting' BEFORE 'processing';--> statement-breakpoint
ALTER TYPE "public"."job_status" ADD VALUE 'ready' BEFORE 'failed';--> statement-breakpoint
ALTER TABLE "job_records" ADD COLUMN "assets" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "job_records" ADD COLUMN "metadata" jsonb;