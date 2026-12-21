-- Run AFTER importing both CSV files into their matching tables.
INSERT INTO vehicle_models(make, model, year_from, year_to, engine_options, market, active)
SELECT make, model, year_from, year_to, engine_options, market, active
FROM vehicle_models_import
WHERE trim(make) <> '' AND trim(model) <> ''
ON CONFLICT(make, model, year_from, year_to) DO UPDATE SET
  engine_options = excluded.engine_options,
  market = excluded.market,
  active = 1;
DROP TABLE vehicle_models_import;
