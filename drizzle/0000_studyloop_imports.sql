CREATE TABLE studyloop_imports (
  sequence INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id TEXT NOT NULL,
  exam_id TEXT NOT NULL,
  title TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  subject_name TEXT NOT NULL,
  chapter_id TEXT NOT NULL,
  chapter_name TEXT NOT NULL,
  section_id TEXT NOT NULL,
  section_name TEXT NOT NULL,
  imported_at TEXT NOT NULL,
  payload TEXT NOT NULL,
  UNIQUE(owner_id, exam_id)
);
--> statement-breakpoint
CREATE INDEX studyloop_imports_owner_sequence ON studyloop_imports (owner_id, sequence);
--> statement-breakpoint
CREATE INDEX studyloop_imports_subject_scope ON studyloop_imports (owner_id, subject_id);
--> statement-breakpoint
CREATE INDEX studyloop_imports_chapter_scope ON studyloop_imports (owner_id, chapter_id);
--> statement-breakpoint
CREATE INDEX studyloop_imports_section_scope ON studyloop_imports (owner_id, section_id);
--> statement-breakpoint
CREATE TRIGGER studyloop_imports_scope_guard BEFORE INSERT ON studyloop_imports
WHEN EXISTS (
  SELECT 1 FROM studyloop_imports WHERE owner_id = NEW.owner_id AND (
    (subject_id = NEW.subject_id AND subject_name <> NEW.subject_name)
    OR (chapter_id = NEW.chapter_id AND (chapter_name <> NEW.chapter_name OR subject_id <> NEW.subject_id))
    OR (section_id = NEW.section_id AND (section_name <> NEW.section_name OR chapter_id <> NEW.chapter_id))
  )
)
BEGIN
  SELECT RAISE(ABORT, 'studyloop_scope_conflict');
END;

