CREATE TABLE studyloop_handoffs (
  owner_id TEXT NOT NULL,
  id TEXT NOT NULL,
  summary TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  PRIMARY KEY (owner_id,id)
);
--> statement-breakpoint
CREATE INDEX studyloop_handoffs_expiry ON studyloop_handoffs(owner_id,expires_at);
