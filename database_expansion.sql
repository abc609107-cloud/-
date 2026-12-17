-- سكة: توسعة موسوعة بيانات السيارات — Migration آمنة على D1
-- شغّل هذا الملف مرة واحدة في Cloudflare D1 Console على قاعدة sekka-db.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS data_sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  publisher TEXT,
  url TEXT,
  license TEXT,
  accessed_at TEXT,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS vehicle_specs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  make TEXT NOT NULL,
  model TEXT NOT NULL,
  year INTEGER NOT NULL,
  engine TEXT NOT NULL DEFAULT '',
  market TEXT NOT NULL DEFAULT 'مصر',
  system TEXT NOT NULL,
  spec_key TEXT NOT NULL,
  spec_value TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  source_id INTEGER,
  verified_at TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(source_id) REFERENCES data_sources(id)
);
CREATE INDEX IF NOT EXISTS idx_specs_vehicle ON vehicle_specs(make,model,year,engine,market);

CREATE TABLE IF NOT EXISTS maintenance_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  make TEXT NOT NULL,
  model TEXT NOT NULL,
  year_from INTEGER NOT NULL,
  year_to INTEGER NOT NULL,
  engine TEXT NOT NULL DEFAULT '',
  system TEXT NOT NULL,
  operation TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  interval_km INTEGER,
  interval_months INTEGER,
  source_id INTEGER,
  verified_at TEXT,
  FOREIGN KEY(source_id) REFERENCES data_sources(id)
);
CREATE INDEX IF NOT EXISTS idx_maintenance_vehicle ON maintenance_items(make,model,year_from,year_to,engine);

CREATE TABLE IF NOT EXISTS dtc_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL,
  make TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  system TEXT NOT NULL,
  title TEXT NOT NULL,
  symptoms TEXT NOT NULL DEFAULT '',
  causes TEXT NOT NULL DEFAULT '',
  checks TEXT NOT NULL DEFAULT '',
  severity TEXT NOT NULL DEFAULT 'متوسط',
  source_id INTEGER,
  verified_at TEXT,
  FOREIGN KEY(source_id) REFERENCES data_sources(id)
);
CREATE INDEX IF NOT EXISTS idx_dtc_lookup ON dtc_codes(code,make,model);

CREATE TABLE IF NOT EXISTS vehicle_components (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  make TEXT NOT NULL,
  model TEXT NOT NULL,
  year_from INTEGER NOT NULL,
  year_to INTEGER NOT NULL,
  system TEXT NOT NULL,
  component TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  source_id INTEGER,
  verified_at TEXT,
  FOREIGN KEY(source_id) REFERENCES data_sources(id)
);
CREATE INDEX IF NOT EXISTS idx_components_vehicle ON vehicle_components(make,model,year_from,year_to);

INSERT OR IGNORE INTO data_sources(name,publisher,url,license,notes)
SELECT 'NHTSA vPIC','National Highway Traffic Safety Administration','https://vpic.nhtsa.dot.gov/api/','Public API; coverage primarily vehicles intended for the US market','لترميز VIN ومعلومات الشركات؛ لا تعتبر مرجعاً وحيداً لمواصفات السوق المصري.'
WHERE NOT EXISTS (SELECT 1 FROM data_sources WHERE name='NHTSA vPIC');
