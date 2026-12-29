-- New, nullable bookkeeping only. Leave V25's original metadata JSON intact.
ALTER TABLE studyloop_materials ADD COLUMN source_snapshot TEXT;
--> statement-breakpoint
ALTER TABLE studyloop_material_parts ADD COLUMN review_method TEXT;
--> statement-breakpoint
ALTER TABLE studyloop_material_parts ADD COLUMN review_receipt TEXT;
