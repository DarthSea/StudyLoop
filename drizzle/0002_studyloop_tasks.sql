CREATE TABLE studyloop_tasks (
  owner_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  operation_id TEXT NOT NULL,
  link_id TEXT NOT NULL,
  exam_id TEXT,
  details TEXT NOT NULL,
  origin TEXT NOT NULL,
  source_session TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  attempt_id TEXT,
  submitted_at TEXT,
  graded_at TEXT,
  PRIMARY KEY(owner_id,task_id),
  UNIQUE(owner_id,link_id)
);
--> statement-breakpoint
CREATE TABLE studyloop_plan_previews (
  owner_id TEXT NOT NULL,
  preview_id TEXT NOT NULL,
  source_session TEXT,
  change_json TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  PRIMARY KEY(owner_id,preview_id)
);
--> statement-breakpoint
CREATE INDEX studyloop_expiring_previews ON studyloop_plan_previews(owner_id,expires_at);
