-- Postulantes de los formularios de Meta (Lead Ads), cohortes y registro de sincronizaciones (src/sync.ts).
-- A table change is a new numbered file; never edit this one once pushed.
CREATE TABLE leads (
  lead_id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  form_id TEXT NOT NULL,
  form_name TEXT NOT NULL,
  page_name TEXT NOT NULL,
  campaign_name TEXT,
  ad_name TEXT,
  platform TEXT,
  is_organic INTEGER,
  nombre TEXT,
  telefono TEXT,
  email TEXT,
  cuit TEXT,
  domicilio TEXT,
  localidad TEXT,
  experiencia TEXT,
  formacion TEXT,
  modelo TEXT,
  fulltime TEXT,
  motor TEXT,
  actividad TEXT,
  nacimiento TEXT,
  field_data TEXT NOT NULL,
  cohorte TEXT,
  estado TEXT NOT NULL,
  synced_at TEXT NOT NULL
);
CREATE INDEX leads_created_at ON leads (created_at);
CREATE INDEX leads_cohorte ON leads (cohorte);

-- Desde qué fecha de postulación (día en Argentina, YYYY-MM-DD) rige cada cohorte.
CREATE TABLE cohorts (
  starts_on TEXT PRIMARY KEY,
  name TEXT NOT NULL
);
INSERT INTO cohorts (starts_on, name) VALUES
  ('2025-09-01', 'AG - 112025'),
  ('2025-12-01', 'AG - 012026'),
  ('2026-01-06', 'AG - 032026'),
  ('2026-03-01', 'AG - 052026'),
  ('2026-05-01', 'AG - 082026'),
  ('2026-07-31', 'AG - 112026'),
  ('2026-12-01', 'AG - 022027');

-- Formularios de Meta vistos por la sincronización: uno nuevo se avisa en la pantalla de sincronización.
CREATE TABLE lead_forms (
  form_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  page_name TEXT NOT NULL,
  status TEXT NOT NULL,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);

CREATE TABLE sync_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at TEXT NOT NULL,
  finished_at TEXT NOT NULL,
  trigger TEXT NOT NULL,
  status TEXT NOT NULL,
  new_leads INTEGER NOT NULL,
  forms INTEGER NOT NULL,
  detail TEXT NOT NULL
);
CREATE INDEX sync_runs_started_at ON sync_runs (started_at);
