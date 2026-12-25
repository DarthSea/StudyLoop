ALTER TABLE studyloop_imports ADD COLUMN source_session TEXT;
--> statement-breakpoint
ALTER TABLE studyloop_imports ADD COLUMN source_url TEXT;
--> statement-breakpoint
CREATE TABLE studyloop_submissions (
  sequence INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id TEXT NOT NULL,
  attempt_id TEXT NOT NULL,
  exam_id TEXT NOT NULL,
  grading_id TEXT NOT NULL,
  submitted_at TEXT NOT NULL,
  payload TEXT NOT NULL,
  UNIQUE(owner_id, attempt_id),
  UNIQUE(owner_id, grading_id)
);
--> statement-breakpoint
CREATE INDEX studyloop_submissions_owner_sequence ON studyloop_submissions(owner_id,sequence);
--> statement-breakpoint
CREATE TABLE studyloop_answer_images (
  owner_id TEXT NOT NULL,
  attempt_id TEXT NOT NULL,
  image_id TEXT NOT NULL,
  data_url TEXT NOT NULL,
  PRIMARY KEY(owner_id,attempt_id,image_id)
);
--> statement-breakpoint
CREATE TABLE studyloop_grades (
  sequence INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id TEXT NOT NULL,
  attempt_id TEXT NOT NULL,
  grading_id TEXT NOT NULL,
  imported_at TEXT NOT NULL,
  payload TEXT NOT NULL,
  UNIQUE(owner_id,attempt_id),
  UNIQUE(owner_id,grading_id),
  FOREIGN KEY(owner_id,attempt_id) REFERENCES studyloop_submissions(owner_id,attempt_id)
);
--> statement-breakpoint
CREATE INDEX studyloop_grades_owner_sequence ON studyloop_grades(owner_id,sequence);
