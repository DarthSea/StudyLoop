CREATE TABLE studyloop_materials (
  owner_id TEXT NOT NULL,
  id TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  digest TEXT NOT NULL,
  meta TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  search_key TEXT NOT NULL,
  bytes INTEGER NOT NULL CHECK(bytes > 0),
  index_bytes INTEGER NOT NULL CHECK(index_bytes > 0),
  segments INTEGER NOT NULL CHECK(segments > 0),
  status TEXT NOT NULL CHECK(status IN ('uploading','ready','deleting')),
  created_at TEXT NOT NULL,
  PRIMARY KEY(owner_id,id),
  UNIQUE(owner_id,digest)
);
--> statement-breakpoint
CREATE INDEX studyloop_materials_owner ON studyloop_materials(owner_id,status,created_at);
--> statement-breakpoint
CREATE TABLE studyloop_material_parts (
  owner_id TEXT NOT NULL,
  material_id TEXT NOT NULL,
  position INTEGER NOT NULL CHECK(position > 0),
  body TEXT NOT NULL,
  PRIMARY KEY(owner_id,material_id,position),
  FOREIGN KEY(owner_id,material_id) REFERENCES studyloop_materials(owner_id,id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE studyloop_material_drafts (
  owner_id TEXT NOT NULL,
  id TEXT NOT NULL,
  material_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  details TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY(owner_id,id),
  FOREIGN KEY(owner_id,material_id,position) REFERENCES studyloop_material_parts(owner_id,material_id,position) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX studyloop_material_drafts_by_file ON studyloop_material_drafts(owner_id,material_id,position);
