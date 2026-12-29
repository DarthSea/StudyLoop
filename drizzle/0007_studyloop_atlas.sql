CREATE TABLE studyloop_atlas_versions (
  owner_id TEXT NOT NULL,
  point_id TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  chapter_id TEXT NOT NULL,
  section_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK(version > 0),
  status TEXT NOT NULL CHECK(status IN ('draft','confirmed','dismissed')),
  author TEXT NOT NULL CHECK(author IN ('user','agent')),
  source_session TEXT,
  created_at TEXT NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY(owner_id, point_id, version)
);
--> statement-breakpoint
CREATE INDEX studyloop_atlas_subject ON studyloop_atlas_versions(owner_id, subject_id, point_id, version, status);
--> statement-breakpoint
CREATE TABLE studyloop_atlas_access (
  owner_id TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  permission TEXT NOT NULL CHECK(permission IN ('off','read','propose')),
  PRIMARY KEY(owner_id, subject_id)
);
