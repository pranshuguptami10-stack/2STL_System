CREATE TYPE "public"."job_preset" AS ENUM('game_asset', '3d_print');--> statement-breakpoint
ALTER TYPE "public"."job_status" ADD VALUE 'generating' BEFORE 'processing';--> statement-breakpoint
ALTER TABLE "job_records" ADD COLUMN "preset" "job_preset" DEFAULT '3d_print' NOT NULL;