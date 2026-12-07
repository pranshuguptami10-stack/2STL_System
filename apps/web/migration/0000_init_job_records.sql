CREATE TYPE "public"."job_status" AS ENUM('queued', 'processing', 'completed', 'failed');--> statement-breakpoint
CREATE TABLE "job_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"status" "job_status" DEFAULT 'queued' NOT NULL,
	"input_image_key" text NOT NULL,
	"output_model_key" text,
	"fal_request_id" text,
	"error_message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "job_records_input_image_key_nonempty" CHECK (length(trim("job_records"."input_image_key")) > 0),
	CONSTRAINT "job_records_completed_at_consistent" CHECK (("job_records"."status" = 'completed') = ("job_records"."completed_at" is not null)),
	CONSTRAINT "job_records_completed_has_model" CHECK ("job_records"."status" <> 'completed' or "job_records"."output_model_key" is not null),
	CONSTRAINT "job_records_failed_has_error" CHECK ("job_records"."status" <> 'failed' or "job_records"."error_message" is not null)
);
--> statement-breakpoint
CREATE INDEX "job_records_status_created_at_idx" ON "job_records" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "job_records_fal_request_id_unique" ON "job_records" USING btree ("fal_request_id") WHERE "job_records"."fal_request_id" is not null;
--> statement-breakpoint
CREATE FUNCTION "set_job_records_updated_at"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	NEW."updated_at" = now();
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "job_records_updated_at_trigger" BEFORE UPDATE ON "job_records" FOR EACH ROW EXECUTE FUNCTION "set_job_records_updated_at"();
