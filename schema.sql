-- سكة: مخطط قاعدة بيانات Cloudflare D1
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS vehicle_models (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  make TEXT NOT NULL,
  model TEXT NOT NULL,
  year_from INTEGER NOT NULL,
  year_to INTEGER NOT NULL,
  engine_options TEXT NOT NULL DEFAULT '["غير محدد"]',
  market TEXT NOT NULL DEFAULT 'مصر',
  active INTEGER NOT NULL DEFAULT 1,
  UNIQUE(make, model, year_from, year_to)
);
CREATE INDEX IF NOT EXISTS idx_vehicle_make_model ON vehicle_models(make, model, active);

CREATE TABLE IF NOT EXISTS service_requests (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  make TEXT NOT NULL,
  model TEXT NOT NULL,
  year INTEGER,
  engine TEXT,
  service TEXT NOT NULL,
  location TEXT NOT NULL,
  problem TEXT,
  created_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new'
);
CREATE INDEX IF NOT EXISTS idx_requests_created ON service_requests(created_at);

CREATE TABLE IF NOT EXISTS ai_usage (
  usage_key TEXT NOT NULL,
  usage_day TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (usage_key, usage_day)
);

-- بيانات بداية شائعة في السوق المصري. السنوات نطاقات تعريفية للبحث وليست إثباتاً
-- لتوافر كل فئة/محرك في كل سوق. حدّثها وفق كتالوج موثوق خاص برقم الشاسيه والسوق.
INSERT OR IGNORE INTO vehicle_models (make, model, year_from, year_to, engine_options) VALUES
('Hyundai','Accent',2000,2026,'["غير محدد"]'),
('Hyundai','Elantra',2000,2026,'["غير محدد"]'),
('Hyundai','Tucson',2005,2026,'["غير محدد"]'),
('Hyundai','Verna',2004,2019,'["غير محدد"]'),
('Kia','Cerato',2004,2026,'["غير محدد"]'),
('Kia','Sportage',2005,2026,'["غير محدد"]'),
('Kia','Picanto',2004,2026,'["غير محدد"]'),
('Nissan','Sunny',2000,2026,'["غير محدد"]'),
('Nissan','Qashqai',2007,2026,'["غير محدد"]'),
('Nissan','Sentra',2000,2026,'["غير محدد"]'),
('Toyota','Corolla',2000,2026,'["غير محدد"]'),
('Toyota','Yaris',2000,2026,'["غير محدد"]'),
('Toyota','Fortuner',2005,2026,'["غير محدد"]'),
('Chevrolet','Optra',2000,2026,'["غير محدد"]'),
('Chevrolet','Aveo',2000,2026,'["غير محدد"]'),
('Chevrolet','Cruze',2008,2019,'["غير محدد"]'),
('Renault','Logan',2004,2026,'["غير محدد"]'),
('Renault','Megane',2000,2026,'["غير محدد"]'),
('Renault','Duster',2010,2026,'["غير محدد"]'),
('Mitsubishi','Lancer',2000,2026,'["غير محدد"]'),
('Mitsubishi','Outlander',2003,2026,'["غير محدد"]'),
('Peugeot','301',2012,2026,'["غير محدد"]'),
('Peugeot','3008',2008,2026,'["غير محدد"]'),
('Skoda','Octavia',2000,2026,'["غير محدد"]'),
('Skoda','Fabia',2000,2026,'["غير محدد"]'),
('Volkswagen','Golf',2000,2026,'["غير محدد"]'),
('Volkswagen','Passat',2000,2026,'["غير محدد"]'),
('BMW','3 Series',2000,2026,'["غير محدد"]'),
('BMW','5 Series',2000,2026,'["غير محدد"]'),
('Mercedes-Benz','C-Class',2000,2026,'["غير محدد"]'),
('Mercedes-Benz','E-Class',2000,2026,'["غير محدد"]'),
('Honda','Civic',2000,2026,'["غير محدد"]'),
('Suzuki','Swift',2000,2026,'["غير محدد"]'),
('Suzuki','Dzire',2017,2026,'["غير محدد"]'),
('Chery','Arrizo 5',2018,2026,'["غير محدد"]'),
('Chery','Tiggo 7',2016,2026,'["غير محدد"]'),
('MG','5',2018,2026,'["غير محدد"]'),
('MG','ZS',2017,2026,'["غير محدد"]'),
('MG','HS',2018,2026,'["غير محدد"]'),
('Geely','Emgrand',2008,2026,'["غير محدد"]'),
('BYD','F3',2005,2026,'["غير محدد"]');