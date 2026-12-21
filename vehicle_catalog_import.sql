-- Run FIRST. Creates empty import tables only; does not modify existing vehicle data.
CREATE TABLE IF NOT EXISTS vehicle_models_import (
  make TEXT NOT NULL, model TEXT NOT NULL, year_from INTEGER NOT NULL, year_to INTEGER NOT NULL,
  engine_options TEXT NOT NULL, market TEXT NOT NULL, active INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS vehicle_engine_catalog (
  id INTEGER PRIMARY KEY AUTOINCREMENT, make_group TEXT, make TEXT NOT NULL, model TEXT NOT NULL,
  generation TEXT, gen_year_start INTEGER, gen_year_end INTEGER, body_type TEXT, engine_label TEXT,
  fuel_type TEXT, cylinders INTEGER, displacement_cc INTEGER, power_hp REAL, torque_nm REAL,
  transmission TEXT, drivetrain TEXT, zero_to_100_s REAL, top_speed_kmh REAL,
  fuel_economy_combined_l100 REAL, length_mm REAL, width_mm REAL, height_mm REAL,
  wheelbase_mm REAL, curb_weight_kg REAL
);
CREATE INDEX IF NOT EXISTS idx_engine_catalog_vehicle ON vehicle_engine_catalog(make,model,gen_year_start,gen_year_end);
CREATE INDEX IF NOT EXISTS idx_engine_catalog_make ON vehicle_engine_catalog(make,model);
