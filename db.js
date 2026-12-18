// Base de datos SQLite (modulo nativo de Node) y esquema del sistema de turnos.
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(process.env.DB_FILE || path.join(DATA_DIR, 'turnos.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, pass TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','operador','profesional','paciente')),
  nombre TEXT NOT NULL, professional_id INTEGER, patient_id INTEGER, activo INTEGER NOT NULL DEFAULT 1,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS professionals (
  id INTEGER PRIMARY KEY, legacy_id INTEGER, nombre TEXT NOT NULL,
  tipo TEXT NOT NULL DEFAULT 'ortesista', matricula TEXT, email TEXT, telefono TEXT,
  intervalo INTEGER NOT NULL DEFAULT 30, dias TEXT NOT NULL DEFAULT '1,2,3,4,5',
  franjas TEXT NOT NULL DEFAULT '[["08:30","12:00"],["16:00","20:00"]]',
  reservable INTEGER NOT NULL DEFAULT 1, activo INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS derivantes (
  id INTEGER PRIMARY KEY, legacy_id INTEGER, tipo TEXT NOT NULL DEFAULT 'medico',
  nombre TEXT NOT NULL, especialidad TEXT, telefono TEXT, email TEXT, activo INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS patients (
  id INTEGER PRIMARY KEY, legacy_id INTEGER, apellido TEXT NOT NULL, nombre TEXT NOT NULL DEFAULT '',
  dni TEXT, sexo TEXT, fecha_nac TEXT, fecha_alta TEXT, direccion TEXT, localidad TEXT, provincia TEXT, cp TEXT,
  telefono TEXT, celular TEXT, email TEXT, obra_social TEXT, nro_afiliado TEXT,
  diabetico INTEGER NOT NULL DEFAULT 0, actividad_fisica INTEGER NOT NULL DEFAULT 0, actividad_tipo TEXT,
  usa_plantillas TEXT, profesion TEXT, observaciones TEXT, proxima_visita TEXT,
  notificar TEXT NOT NULL DEFAULT 'ambos', activo INTEGER NOT NULL DEFAULT 1,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_pat_nombre ON patients(apellido, nombre);
CREATE INDEX IF NOT EXISTS ix_pat_dni ON patients(dni);
CREATE TABLE IF NOT EXISTS appointments (
  id INTEGER PRIMARY KEY, legacy_id INTEGER, patient_id INTEGER NOT NULL REFERENCES patients(id),
  professional_id INTEGER NOT NULL REFERENCES professionals(id), fecha TEXT NOT NULL, hora TEXT NOT NULL,
  tipo TEXT NOT NULL DEFAULT 'estudio_pisada',
  estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','confirmado','en_espera','atendiendo','atendido','ausente','cancelado')),
  observaciones TEXT, primera_vez INTEGER NOT NULL DEFAULT 0, origen TEXT NOT NULL DEFAULT 'operador',
  created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_turno_libre ON appointments(professional_id, fecha, hora) WHERE estado <> 'cancelado';
CREATE INDEX IF NOT EXISTS ix_turno_fecha ON appointments(fecha);
CREATE INDEX IF NOT EXISTS ix_turno_pac ON appointments(patient_id);
CREATE TABLE IF NOT EXISTS atenciones (
  id INTEGER PRIMARY KEY, legacy_id INTEGER, patient_id INTEGER NOT NULL REFERENCES patients(id),
  professional_id INTEGER, appointment_id INTEGER, derivante_id INTEGER, fecha TEXT NOT NULL,
  tipo TEXT NOT NULL DEFAULT 'otro', titulo TEXT, detalle TEXT, datos TEXT, proxima_visita TEXT,
  created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_aten_pac ON atenciones(patient_id, fecha);
CREATE TABLE IF NOT EXISTS estudios (
  id INTEGER PRIMARY KEY, legacy_id INTEGER, patient_id INTEGER NOT NULL REFERENCES patients(id),
  professional_id INTEGER, fecha TEXT NOT NULL, tipo_pisada TEXT, tipo_pie TEXT, pie_der TEXT, pie_izq TEXT,
  peso REAL, estatura REAL, nro_calzado TEXT, observaciones TEXT, archivo TEXT, archivo_nombre TEXT,
  origen TEXT NOT NULL DEFAULT 'manual', datos TEXT, created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_est_pac ON estudios(patient_id, fecha);
CREATE TABLE IF NOT EXISTS plantillas (
  id INTEGER PRIMARY KEY, patient_id INTEGER NOT NULL REFERENCES patients(id), fecha_entrega TEXT NOT NULL,
  renovar_meses INTEGER NOT NULL DEFAULT 12, ultimo_aviso TEXT, nota TEXT, created_by INTEGER,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_plant_pac ON plantillas(patient_id);
CREATE TABLE IF NOT EXISTS notificaciones (
  id INTEGER PRIMARY KEY, patient_id INTEGER, tipo TEXT, canal TEXT NOT NULL, destino TEXT, asunto TEXT,
  mensaje TEXT NOT NULL, estado TEXT NOT NULL, error TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS feriados (fecha TEXT PRIMARY KEY, nombre TEXT);
CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT);
`);

// Migraciones simples (columnas agregadas despues de la primera version)
try { db.exec('ALTER TABLE professionals ADD COLUMN foto TEXT'); } catch { /* ya existe */ }

for (const c of ["estado TEXT NOT NULL DEFAULT 'terminado'", 'appointment_id INTEGER', 'derivante_id INTEGER', 'kinesiologo_id INTEGER', 'cerrado_at TEXT']) {
  try { db.exec('ALTER TABLE estudios ADD COLUMN ' + c); } catch { /* ya existe */ }
}
const q = (sql, ...p) => db.prepare(sql).all(...p);
const q1 = (sql, ...p) => db.prepare(sql).get(...p);
const run = (sql, ...p) => db.prepare(sql).run(...p);
const tx = (fn) => { db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };

const DEFAULTS = {
  clinica_nombre: 'Ortopedia Neo',
  clinica_direccion: 'Av. Edison 994 (esq. Civit), Santa Rosa, La Pampa',
  clinica_tel: '(02954) 454333',
  meses_renovacion: '12',
  aviso_dias: '15',
  dias_anticipacion_max: '60',
  auto_renovaciones: '0',
  auto_recordatorios: '0',
  msg_confirmacion: 'Hola {nombre}, tu turno en {clinica} quedó confirmado: {tipo} con {profesional} el {fecha} a las {hora} hs. Dirección: {direccion}. Si no podés asistir avisanos al {tel}.',
  msg_renovacion: 'Hola {nombre}, desde {clinica} te recordamos que ya es momento de renovar tus plantillas ortopédicas (entregadas el {entrega}). Podés pedir turno desde nuestra web o llamando al {tel}.',
  msg_recordatorio: 'Hola {nombre}, te recordamos tu turno en {clinica} mañana {fecha} a las {hora} hs con {profesional}.',
  smtp_host: '', smtp_port: '587', smtp_user: '', smtp_pass: '', smtp_from: '',
  wa_token: '', wa_phone_id: '',
};
// Los datos de correo/WhatsApp pueden venir de variables de entorno (en hosting sin disco permanente no se pierden al reiniciar)
const ENV_SETTINGS = { smtp_host: 'SMTP_HOST', smtp_port: 'SMTP_PORT', smtp_user: 'SMTP_USER', smtp_pass: 'SMTP_PASS', smtp_from: 'SMTP_FROM', wa_token: 'WA_TOKEN', wa_phone_id: 'WA_PHONE_ID' };
const getSettings = () => { const s = { ...DEFAULTS }; for (const r of q('SELECT k,v FROM settings')) s[r.k] = r.v; for (const [k, e] of Object.entries(ENV_SETTINGS)) if (process.env[e]) s[k] = process.env[e]; return s; };
const setSetting = (k, v) => run('INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', k, String(v ?? ''));

module.exports = { db, q, q1, run, tx, getSettings, setSetting, DEFAULTS, DATA_DIR };
