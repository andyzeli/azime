ALTER TABLE "patientcase" ADD COLUMN "track" varchar(20) DEFAULT 'exam' NOT NULL;--> statement-breakpoint
ALTER TABLE "patientcase" ADD COLUMN "injuries" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
-- The single date and type become the case's one injury; an undated default case gets none.
UPDATE "patientcase" SET "injuries" = jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'date', "date_of_injury", 'type', "injury_type", 'description', NULL))
WHERE "date_of_injury" IS NOT NULL OR "injury_type" <> 'specific';--> statement-breakpoint
-- Frozen snapshots carry the same fields in caseContext (analyses) or intro (reports).
-- A snapshot matching the case's injury takes the case's (same id); one taken before
-- the case changed keeps its own values under a new id.
CREATE FUNCTION pg_temp.injuries_context(c jsonb, case_injuries jsonb) RETURNS jsonb LANGUAGE sql AS $$
  SELECT (c - 'injuryType' - 'dateOfInjury') || jsonb_build_object('injuries',
    CASE
      WHEN c->>'dateOfInjury' IS NULL AND c->>'injuryType' = 'specific' THEN '[]'::jsonb
      WHEN case_injuries->0->>'date' IS NOT DISTINCT FROM c->>'dateOfInjury'
        AND case_injuries->0->>'type' = c->>'injuryType' THEN case_injuries
      ELSE jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'date', c->'dateOfInjury', 'type', c->'injuryType', 'description', NULL))
    END)
$$;--> statement-breakpoint
UPDATE "case_refined_pre_exam_analysis" a SET "input_snapshot" = jsonb_set(a."input_snapshot", '{input,caseContext}', pg_temp.injuries_context(a."input_snapshot"#>'{input,caseContext}', p."injuries"))
FROM "patientcase" p WHERE p."id" = a."case_id" AND a."input_snapshot"#>'{input,caseContext}' ? 'injuryType';--> statement-breakpoint
UPDATE "case_post_exam_analysis" a SET "input_snapshot" = jsonb_set(a."input_snapshot", '{input,caseContext}', pg_temp.injuries_context(a."input_snapshot"#>'{input,caseContext}', p."injuries"))
FROM "patientcase" p WHERE p."id" = a."case_id" AND a."input_snapshot"#>'{input,caseContext}' ? 'injuryType';--> statement-breakpoint
UPDATE "case_report" r SET "input" = jsonb_set(r."input", '{intro}', pg_temp.injuries_context(r."input"->'intro', p."injuries"))
FROM "patientcase" p WHERE p."id" = r."case_id" AND r."input"->'intro' ? 'injuryType';--> statement-breakpoint
ALTER TABLE "patientcase" DROP COLUMN "injury_type";--> statement-breakpoint
ALTER TABLE "patientcase" DROP COLUMN "date_of_injury";
