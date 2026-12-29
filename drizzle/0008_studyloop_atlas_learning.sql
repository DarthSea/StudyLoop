ALTER TABLE studyloop_atlas_access ADD COLUMN learning_sync INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE studyloop_atlas_versions ADD COLUMN operation_id TEXT;
--> statement-breakpoint
ALTER TABLE studyloop_atlas_versions ADD COLUMN proposal_base INTEGER;
--> statement-breakpoint
ALTER TABLE studyloop_atlas_versions ADD COLUMN title_key TEXT;
--> statement-breakpoint
ALTER TABLE studyloop_atlas_versions ADD COLUMN accepted_revision INTEGER;
--> statement-breakpoint
ALTER TABLE studyloop_atlas_versions ADD COLUMN reference_data TEXT;
--> statement-breakpoint
CREATE UNIQUE INDEX studyloop_atlas_proposal_replay ON studyloop_atlas_versions(owner_id, operation_id);
--> statement-breakpoint
CREATE TABLE studyloop_atlas_learning (
  owner_id TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  point_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK(revision > 0),
  operation_id TEXT NOT NULL,
  base_revision INTEGER NOT NULL CHECK(base_revision >= 0),
  content_version INTEGER NOT NULL CHECK(content_version > 0),
  proposal_id TEXT,
  author TEXT NOT NULL CHECK(author IN ('user','agent')),
  source_session TEXT,
  created_at TEXT NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY(owner_id, point_id, revision),
  UNIQUE(owner_id, operation_id)
);
--> statement-breakpoint
CREATE INDEX studyloop_atlas_learning_subject ON studyloop_atlas_learning(owner_id, subject_id, point_id, revision);
--> statement-breakpoint
CREATE TABLE studyloop_atlas_directories (
  owner_id TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  subject_name TEXT NOT NULL,
  chapter_id TEXT NOT NULL,
  chapter_name TEXT NOT NULL,
  section_id TEXT NOT NULL,
  section_name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY(owner_id, section_id)
);
--> statement-breakpoint
CREATE INDEX studyloop_atlas_directory_subject ON studyloop_atlas_directories(owner_id, subject_id, chapter_id);
--> statement-breakpoint
CREATE TRIGGER studyloop_atlas_directory_guard BEFORE INSERT ON studyloop_imports
WHEN EXISTS (
  SELECT 1 FROM studyloop_atlas_directories WHERE owner_id=NEW.owner_id AND (
    (subject_id=NEW.subject_id AND subject_name<>NEW.subject_name)
    OR (chapter_id=NEW.chapter_id AND (chapter_name<>NEW.chapter_name OR subject_id<>NEW.subject_id))
    OR (section_id=NEW.section_id AND (section_name<>NEW.section_name OR chapter_id<>NEW.chapter_id))
  )
)
BEGIN
  SELECT RAISE(ABORT, 'studyloop_scope_conflict');
END;
