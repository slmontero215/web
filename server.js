// Sistema de turnos - Ortopedia Neo. Servidor web (Express + SQLite).
const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const { q, q1, run, tx, getSettings, setSetting, DEFAULTS, DATA_DIR } = require('./db');
const notif = require('./notify');
const { extractStudy } = require('./pdf');

const PORT = process.env.PORT || 3000;
const UPLOADS = path.join(DATA_DIR, 'estudios');
fs.mkdirSync(UPLOADS, { recursive: true });
const upload = multer({ dest: UPLOADS, limits: { fileSize: 20 * 1024 * 1024 } });
const app = express();
app.disable('x-powered-by');
if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1); // detras del proxy HTTPS del hosting
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('X-Frame-Options', 'SAMEORIGIN'); res.setHeader('Referrer-Policy', 'same-origin');
  if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
  next();
});
app.use(express.json({ limit: '1mb' }));

// ---------- utilidades ----------
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !Number.isNaN(Date.parse(s));
const isHora = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s || '');
const str = (v, max = 500) => (v == null ? null : String(v).trim().slice(0, max) || null);
const bool = (v) => (v === true || v === 1 || v === '1' || v === 'on' || v === 'true' ? 1 : 0);
const num = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));
const fail = (res, code, msg) => res.status(code).json({ error: msg });
const wrap = (fn) => (req, res) => { try { const r = fn(req, res); if (r !== undefined && !res.headersSent) res.json(r); } catch (e) { if (!e.status) console.error(e); if (!res.headersSent) fail(res, e.status || 500, e.status ? e.message : 'Error interno'); } };
const httpErr = (status, msg) => Object.assign(new Error(msg), { status });

function hashPass(p, salt = crypto.randomBytes(16).toString('hex')) {
  return `${salt}:${crypto.scryptSync(p, salt, 64).toString('hex')}`;
}
function checkPass(p, stored) {
  const [salt, h] = String(stored).split(':');
  const a = Buffer.from(h || '', 'hex'), b = crypto.scryptSync(String(p), salt || '', 64);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ---------- sesiones ----------
const COOKIE = 'neo_sid';
const parseCookies = (req) => Object.fromEntries((req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).filter((x) => x[0]));
app.use((req, res, next) => {
  const tok = parseCookies(req)[COOKIE];
  req.user = null;
  if (tok) {
    const s = q1('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires>? AND u.activo=1', tok, Date.now());
    if (s) req.user = s;
  }
  next();
});
function startSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  run('INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)', token, userId, Date.now() + 12 * 3600 * 1000);
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${12 * 3600}${res.req.secure ? '; Secure' : ''}`);
}
const needAuth = (req, res, next) => (req.user ? next() : fail(res, 401, 'Iniciá sesión'));
const staff = (req, res, next) => (req.user && req.user.role !== 'paciente' ? next() : fail(res, req.user ? 403 : 401, 'Sin permiso'));
const admin = (req, res, next) => (req.user && req.user.role === 'admin' ? next() : fail(res, req.user ? 403 : 401, 'Solo administradores'));
const publicUser = (u) => ({ id: u.id, username: u.username, nombre: u.nombre, role: u.role, professional_id: u.professional_id, patient_id: u.patient_id });

// Limitador simple de intentos de login/registro por IP
const attempts = new Map();
function throttle(key, max = 8, windowMs = 10 * 60 * 1000) {
  const now = Date.now(); const a = (attempts.get(key) || []).filter((t) => now - t < windowMs);
  if (a.length >= max) throw httpErr(429, 'Demasiados intentos. Probá de nuevo en unos minutos.');
  a.push(now); attempts.set(key, a);
}

// ---------- autenticacion ----------
app.post('/api/login', wrap((req, res) => {
  throttle(`login:${req.ip}`);
  const { username, password } = req.body || {};
  const u = q1('SELECT * FROM users WHERE lower(username)=lower(?) AND activo=1', str(username, 80) || '');
  if (!u || !checkPass(password || '', u.pass)) throw httpErr(401, 'Usuario o contraseña incorrectos');
  startSession(res, u.id);
  return { user: publicUser(u) };
}));
app.post('/api/logout', wrap((req, res) => {
  const tok = parseCookies(req)[COOKIE]; if (tok) run('DELETE FROM sessions WHERE token=?', tok);
  res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; Path=/; Max-Age=0`); return { ok: true };
}));
app.get('/api/me', wrap((req) => ({ user: req.user ? publicUser(req.user) : null, clinica: { nombre: getSettings().clinica_nombre, tel: getSettings().clinica_tel, direccion: getSettings().clinica_direccion } })));

// Autoregistro de pacientes (si el DNI ya existe en la base, se vincula a esa ficha)
app.post('/api/register', wrap((req, res) => {
  throttle(`reg:${req.ip}`, 6);
  const b = req.body || {};
  const dni = String(b.dni || '').replace(/\D/g, '');
  const username = str(b.email, 120)?.toLowerCase();
  if (!str(b.apellido) || !str(b.nombre)) throw httpErr(400, 'Completá nombre y apellido');
  if (dni.length < 6 || dni.length > 9) throw httpErr(400, 'DNI inválido');
  if (!username || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(username)) throw httpErr(400, 'Email inválido');
  if (!b.password || String(b.password).length < 8) throw httpErr(400, 'La contraseña debe tener al menos 8 caracteres');
  if (q1('SELECT 1 FROM users WHERE lower(username)=?', username)) throw httpErr(409, 'Ya existe un usuario con ese email');
  if (!isDate(b.fecha_nac)) throw httpErr(400, 'Fecha de nacimiento inválida');
  let pat = q1('SELECT * FROM patients WHERE dni=?', dni);
  if (pat) {
    // Seguridad: para vincular una ficha existente deben coincidir DNI y fecha de nacimiento
    if (pat.fecha_nac !== b.fecha_nac) throw httpErr(403, 'Los datos no coinciden con la ficha existente. Comunicate con la clínica.');
    if (q1('SELECT 1 FROM users WHERE patient_id=?', pat.id)) throw httpErr(409, 'Ese paciente ya tiene usuario. Comunicate con la clínica.');
    run('UPDATE patients SET email=COALESCE(email,?), celular=COALESCE(celular,?) WHERE id=?', username, str(b.celular, 40), pat.id);
  } else {
    const r = run(`INSERT INTO patients(apellido,nombre,dni,sexo,fecha_nac,fecha_alta,direccion,localidad,celular,email,obra_social,diabetico,actividad_fisica,actividad_tipo,notificar)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, str(b.apellido, 60), str(b.nombre, 60), dni, str(b.sexo, 1), b.fecha_nac, today(), str(b.direccion, 120), str(b.localidad, 80),
      str(b.celular, 40), username, str(b.obra_social, 60), bool(b.diabetico), bool(b.actividad_fisica), str(b.actividad_tipo, 80), ['email', 'whatsapp', 'ambos'].includes(b.notificar) ? b.notificar : 'ambos');
    pat = q1('SELECT * FROM patients WHERE id=?', Number(r.lastInsertRowid));
  }
  const r = run('INSERT INTO users(username,pass,role,nombre,patient_id) VALUES(?,?,?,?,?)', username, hashPass(String(b.password)), 'paciente', `${pat.nombre} ${pat.apellido}`.trim(), pat.id);
  startSession(res, Number(r.lastInsertRowid));
  return { ok: true };
}));

// ---------- configuracion ----------
const SECRETS = ['smtp_pass', 'wa_token'];
app.get('/api/settings', admin, wrap(() => { const s = getSettings(); for (const k of SECRETS) s[k] = s[k] ? '********' : ''; return s; }));
app.put('/api/settings', admin, wrap((req) => {
  for (const k of Object.keys(DEFAULTS)) {
    if (!(k in (req.body || {}))) continue;
    if (SECRETS.includes(k) && req.body[k] === '********') continue;
    setSetting(k, str(req.body[k], 1000) || '');
  }
  return { ok: true };
}));

// ---------- usuarios (operadores) ----------
app.get('/api/users', admin, wrap(() => q(`SELECT id,username,nombre,role,professional_id,patient_id,activo FROM users ORDER BY role,nombre`)));
app.post('/api/users', admin, wrap((req) => {
  const b = req.body || {};
  if (!['admin', 'operador', 'profesional'].includes(b.role)) throw httpErr(400, 'Rol inválido');
  if (!str(b.username, 60) || !str(b.nombre, 80)) throw httpErr(400, 'Usuario y nombre son obligatorios');
  if (!b.password || String(b.password).length < 8) throw httpErr(400, 'La contraseña debe tener al menos 8 caracteres');
  if (q1('SELECT 1 FROM users WHERE lower(username)=lower(?)', b.username)) throw httpErr(409, 'Ese usuario ya existe');
  const r = run('INSERT INTO users(username,pass,role,nombre,professional_id) VALUES(?,?,?,?,?)', str(b.username, 60), hashPass(String(b.password)), b.role, str(b.nombre, 80), num(b.professional_id));
  return { id: Number(r.lastInsertRowid) };
}));
app.put('/api/users/:id', admin, wrap((req) => {
  const b = req.body || {}; const u = q1('SELECT * FROM users WHERE id=?', req.params.id);
  if (!u || u.role === 'paciente') throw httpErr(404, 'No encontrado');
  if (b.password) { if (String(b.password).length < 8) throw httpErr(400, 'Contraseña de al menos 8 caracteres'); run('UPDATE users SET pass=? WHERE id=?', hashPass(String(b.password)), u.id); run('DELETE FROM sessions WHERE user_id=?', u.id); }
  if (b.nombre) run('UPDATE users SET nombre=? WHERE id=?', str(b.nombre, 80), u.id);
  if (['admin', 'operador', 'profesional'].includes(b.role)) run('UPDATE users SET role=? WHERE id=?', b.role, u.id);
  if ('professional_id' in b) run('UPDATE users SET professional_id=? WHERE id=?', num(b.professional_id), u.id);
  if ('activo' in b) {
    if (u.id === req.user.id && !bool(b.activo)) throw httpErr(400, 'No podés desactivar tu propio usuario');
    run('UPDATE users SET activo=? WHERE id=?', bool(b.activo), u.id); if (!bool(b.activo)) run('DELETE FROM sessions WHERE user_id=?', u.id);
  }
  return { ok: true };
}));
app.post('/api/me/password', needAuth, wrap((req) => {
  const { actual, nueva } = req.body || {};
  if (!checkPass(actual || '', req.user.pass)) throw httpErr(403, 'La contraseña actual no es correcta');
  if (!nueva || String(nueva).length < 8) throw httpErr(400, 'La nueva contraseña debe tener al menos 8 caracteres');
  run('UPDATE users SET pass=? WHERE id=?', hashPass(String(nueva)), req.user.id); return { ok: true };
}));

// ---------- profesionales y derivantes ----------
app.get('/api/professionals', needAuth, wrap((req) => {
  const rows = q('SELECT * FROM professionals WHERE activo=1 ORDER BY nombre');
  return req.user.role === 'paciente'
    ? rows.filter((p) => p.reservable).map((p) => ({ id: p.id, nombre: p.nombre, tipo: p.tipo, foto: p.foto }))
    : rows;
}));
app.get('/api/professionals/all', staff, wrap(() => q('SELECT * FROM professionals ORDER BY activo DESC, nombre')));
const profFields = (b) => {
  const franjas = Array.isArray(b.franjas) ? b.franjas.filter((f) => isHora(f[0]) && isHora(f[1]) && f[0] < f[1]) : [];
  const dias = String(b.dias || '').split(',').map((x) => x.trim()).filter((x) => /^[0-6]$/.test(x));
  return [str(b.nombre, 80), ['ortesista', 'pedicura', 'kinesiologo', 'otro'].includes(b.tipo) ? b.tipo : 'otro', str(b.matricula, 40), str(b.email, 120), str(b.telefono, 40),
    Math.min(120, Math.max(5, num(b.intervalo) || 30)), dias.join(','), JSON.stringify(franjas), bool(b.reservable), bool(b.activo ?? 1)];
};
app.post('/api/professionals', staff, wrap((req) => {
  if (!str(req.body?.nombre)) throw httpErr(400, 'Falta el nombre');
  const r = run('INSERT INTO professionals(nombre,tipo,matricula,email,telefono,intervalo,dias,franjas,reservable,activo) VALUES(?,?,?,?,?,?,?,?,?,?)', ...profFields(req.body));
  return { id: Number(r.lastInsertRowid) };
}));
app.put('/api/professionals/:id', staff, wrap((req) => {
  if (!str(req.body?.nombre)) throw httpErr(400, 'Falta el nombre');
  run('UPDATE professionals SET nombre=?,tipo=?,matricula=?,email=?,telefono=?,intervalo=?,dias=?,franjas=?,reservable=?,activo=? WHERE id=?', ...profFields(req.body), req.params.id);
  return { ok: true };
}));
app.get('/api/derivantes', staff, wrap(() => q('SELECT * FROM derivantes WHERE activo=1 ORDER BY nombre')));
app.post('/api/derivantes', staff, wrap((req) => {
  const b = req.body || {}; if (!str(b.nombre)) throw httpErr(400, 'Falta el nombre');
  const r = run('INSERT INTO derivantes(tipo,nombre,especialidad,telefono,email) VALUES(?,?,?,?,?)', b.tipo === 'kinesiologo' ? 'kinesiologo' : 'medico', str(b.nombre, 80), str(b.especialidad, 60), str(b.telefono, 40), str(b.email, 120));
  return { id: Number(r.lastInsertRowid) };
}));

// Foto del profesional (JPG/PNG/WEBP hasta 3 MB). Sin foto se muestra el muñeco /avatar.svg
const FOTOS = path.join(DATA_DIR, 'fotos'); fs.mkdirSync(FOTOS, { recursive: true });
const memUp = multer({ storage: multer.memoryStorage(), limits: { fileSize: 3 * 1024 * 1024 } });
const imgExt = (b) => (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ? 'jpg'
  : b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? 'png'
  : b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' ? 'webp' : null);
const quitarFoto = (id) => { const p = q1('SELECT foto FROM professionals WHERE id=?', id); if (p?.foto && /^[a-f0-9]{32}\.(jpg|png|webp)$/.test(p.foto)) fs.rmSync(path.join(FOTOS, p.foto), { force: true }); };
app.post('/api/professionals/:id/foto', staff, (req, res, next) => memUp.single('foto')(req, res, (e) => (e ? fail(res, 400, 'La imagen es demasiado grande (máximo 3 MB)') : next())), wrap((req) => {
  if (!q1('SELECT 1 FROM professionals WHERE id=?', req.params.id)) throw httpErr(404, 'Profesional no encontrado');
  if (!req.file) throw httpErr(400, 'Elegí una imagen');
  const ext = imgExt(req.file.buffer); if (!ext) throw httpErr(400, 'Solo se aceptan imágenes JPG, PNG o WEBP');
  const name = `${crypto.randomBytes(16).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(FOTOS, name), req.file.buffer);
  quitarFoto(req.params.id); run('UPDATE professionals SET foto=? WHERE id=?', name, req.params.id);
  return { foto: name };
}));
app.delete('/api/professionals/:id/foto', staff, wrap((req) => { quitarFoto(req.params.id); run('UPDATE professionals SET foto=NULL WHERE id=?', req.params.id); return { ok: true }; }));
app.get('/api/professionals/:id/foto', needAuth, (req, res) => {
  const p = q1('SELECT foto FROM professionals WHERE id=?', req.params.id);
  if (!p?.foto || !/^[a-f0-9]{32}\.(jpg|png|webp)$/.test(p.foto) || !fs.existsSync(path.join(FOTOS, p.foto))) return res.redirect('/avatar.svg');
  res.setHeader('Cache-Control', 'private, max-age=86400'); res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(path.join(FOTOS, p.foto));
});

// ---------- pacientes ----------
const PAT_FIELDS = ['apellido', 'nombre', 'dni', 'sexo', 'fecha_nac', 'direccion', 'localidad', 'provincia', 'cp', 'telefono', 'celular', 'email', 'obra_social', 'nro_afiliado', 'actividad_tipo', 'usa_plantillas', 'profesion', 'observaciones', 'notificar'];
function patValues(b) {
  if (!str(b.apellido, 60)) throw httpErr(400, 'El apellido es obligatorio');
  if (b.fecha_nac && !isDate(b.fecha_nac)) throw httpErr(400, 'Fecha de nacimiento inválida');
  if (b.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(b.email)) throw httpErr(400, 'Email inválido');
  const v = {}; for (const f of PAT_FIELDS) v[f] = str(b[f], f === 'observaciones' ? 4000 : 150);
  v.dni = v.dni ? v.dni.replace(/\D/g, '') : null; v.email = v.email ? v.email.toLowerCase() : null;
  if (!['email', 'whatsapp', 'ambos', 'ninguno'].includes(v.notificar)) v.notificar = 'ambos';
  v.diabetico = bool(b.diabetico); v.actividad_fisica = bool(b.actividad_fisica);
  return v;
}
const patSelect = `SELECT p.*,
  (SELECT MAX(fecha) FROM (SELECT fecha FROM atenciones WHERE patient_id=p.id UNION ALL SELECT fecha FROM appointments WHERE patient_id=p.id AND estado='atendido')) AS ultima_visita,
  (SELECT MIN(fecha||' '||hora) FROM appointments WHERE patient_id=p.id AND fecha>=? AND estado IN ('pendiente','confirmado')) AS proximo_turno
  FROM patients p`;
app.get('/api/patients', staff, wrap((req) => {
  const t = String(req.query.q || '').trim();
  const params = [today()]; let where = 'WHERE p.activo=1';
  if (t) {
    const words = t.split(/\s+/).slice(0, 4);
    for (const w of words) { where += ' AND (p.apellido LIKE ? OR p.nombre LIKE ? OR p.dni LIKE ? OR p.celular LIKE ? OR p.telefono LIKE ?)'; const l = `%${w}%`; params.push(l, l, l, l, l); }
  }
  return q(`${patSelect} ${where} ORDER BY p.apellido, p.nombre LIMIT 100`, ...params);
}));
app.get('/api/patients/:id', staff, wrap((req) => {
  const id = Number(req.params.id);
  const p = q1(`${patSelect} WHERE p.id=?`, today(), id); if (!p) throw httpErr(404, 'Paciente no encontrado');
  return {
    paciente: p,
    historia: q(`SELECT a.*, pr.nombre AS profesional, d.nombre AS derivante FROM atenciones a LEFT JOIN professionals pr ON pr.id=a.professional_id LEFT JOIN derivantes d ON d.id=a.derivante_id WHERE a.patient_id=? ORDER BY a.fecha DESC, a.id DESC`, id).map((a) => ({ ...a, datos: undefined })),
    estudios: q(`SELECT e.id,e.fecha,e.tipo_pisada,e.tipo_pie,e.pie_der,e.pie_izq,e.peso,e.estatura,e.nro_calzado,e.observaciones,e.archivo_nombre,e.origen,e.estado, pr.nombre AS profesional, (e.archivo IS NOT NULL) AS tiene_pdf FROM estudios e LEFT JOIN professionals pr ON pr.id=e.professional_id WHERE e.patient_id=? ORDER BY e.fecha DESC, e.id DESC`, id),
    plantillas: q('SELECT * FROM plantillas WHERE patient_id=? ORDER BY fecha_entrega DESC', id),
    turnos: q(`SELECT t.*, pr.nombre AS profesional FROM appointments t JOIN professionals pr ON pr.id=t.professional_id WHERE t.patient_id=? ORDER BY t.fecha DESC, t.hora DESC LIMIT 60`, id),
    usuario: q1('SELECT id,username,activo FROM users WHERE patient_id=?', id) || null,
  };
}));
app.post('/api/patients', staff, wrap((req) => {
  const v = patValues(req.body || {});
  if (v.dni && q1('SELECT 1 FROM patients WHERE dni=?', v.dni) && !req.body.forzar) throw httpErr(409, 'Ya existe un paciente con ese DNI');
  const cols = [...PAT_FIELDS, 'diabetico', 'actividad_fisica', 'fecha_alta'];
  const r = run(`INSERT INTO patients(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')})`, ...PAT_FIELDS.map((f) => v[f]), v.diabetico, v.actividad_fisica, today());
  return { id: Number(r.lastInsertRowid) };
}));
app.put('/api/patients/:id', staff, wrap((req) => {
  const v = patValues(req.body || {});
  const cols = [...PAT_FIELDS, 'diabetico', 'actividad_fisica'];
  run(`UPDATE patients SET ${cols.map((c) => `${c}=?`).join(',')}, proxima_visita=? WHERE id=?`, ...PAT_FIELDS.map((f) => v[f]), v.diabetico, v.actividad_fisica, isDate(req.body.proxima_visita) ? req.body.proxima_visita : null, req.params.id);
  return { ok: true };
}));

// ---------- historia clinica / podologias ----------
const TIPOS_ATENCION = ['pedicura', 'estudio_pisada', 'control', 'entrega_plantillas', 'otro'];
app.post('/api/atenciones', staff, wrap((req) => {
  const b = req.body || {};
  if (!q1('SELECT 1 FROM patients WHERE id=?', num(b.patient_id))) throw httpErr(400, 'Paciente inválido');
  if (!isDate(b.fecha)) throw httpErr(400, 'Fecha inválida');
  if (b.proxima_visita && !isDate(b.proxima_visita)) throw httpErr(400, 'Fecha de próxima visita inválida');
  const tipo = TIPOS_ATENCION.includes(b.tipo) ? b.tipo : 'otro';
  const prof = num(b.professional_id) || req.user.professional_id || null;
  const r = tx(() => {
    const x = run('INSERT INTO atenciones(patient_id,professional_id,appointment_id,derivante_id,fecha,tipo,titulo,detalle,proxima_visita,created_by) VALUES(?,?,?,?,?,?,?,?,?,?)',
      b.patient_id, prof, num(b.appointment_id), num(b.derivante_id), b.fecha, tipo, str(b.titulo, 120), str(b.detalle, 6000), b.proxima_visita || null, req.user.id);
    if (b.proxima_visita) run('UPDATE patients SET proxima_visita=? WHERE id=?', b.proxima_visita, b.patient_id);
    if (tipo === 'entrega_plantillas') run('INSERT INTO plantillas(patient_id,fecha_entrega,renovar_meses,nota,created_by) VALUES(?,?,?,?,?)', b.patient_id, b.fecha, num(b.renovar_meses) || Number(getSettings().meses_renovacion) || 12, str(b.titulo, 200), req.user.id);
    if (num(b.appointment_id)) run("UPDATE appointments SET estado='atendido' WHERE id=? AND estado IN ('pendiente','confirmado','en_espera','atendiendo')", b.appointment_id);
    return x;
  });
  return { id: Number(r.lastInsertRowid) };
}));
app.get('/api/podologias', staff, wrap((req) => q(`SELECT a.id,a.fecha,a.titulo,a.detalle,a.proxima_visita, p.id AS patient_id, p.apellido||' '||p.nombre AS paciente, pr.nombre AS profesional
  FROM atenciones a JOIN patients p ON p.id=a.patient_id LEFT JOIN professionals pr ON pr.id=a.professional_id WHERE a.tipo='pedicura' ORDER BY a.fecha DESC, a.id DESC LIMIT ?`, Math.min(Number(req.query.limit) || 100, 500))));

// ---------- plantillas ----------
app.post('/api/plantillas', staff, wrap((req) => {
  const b = req.body || {};
  if (!q1('SELECT 1 FROM patients WHERE id=?', num(b.patient_id)) || !isDate(b.fecha_entrega)) throw httpErr(400, 'Datos inválidos');
  const r = run('INSERT INTO plantillas(patient_id,fecha_entrega,renovar_meses,nota,created_by) VALUES(?,?,?,?,?)', b.patient_id, b.fecha_entrega, Math.min(60, Math.max(1, num(b.renovar_meses) || 12)), str(b.nota, 300), req.user.id);
  return { id: Number(r.lastInsertRowid) };
}));

// ---------- estudios (PDF + carga manual) ----------
const pdfOnly = (req, res, next) => upload.single('pdf')(req, res, (err) => (err ? fail(res, 400, 'No se pudo recibir el archivo') : next()));
function checkPdf(file) {
  if (!file) return;
  const head = fs.readFileSync(file.path).subarray(0, 5).toString('latin1');
  if (head !== '%PDF-') { fs.unlinkSync(file.path); throw httpErr(400, 'El archivo no es un PDF válido'); }
}
// Consulta de estudios con filtros (fecha, paciente/DNI, profesional, pisada, pie, origen, estado)
app.get('/api/estudios', staff, wrap((req) => {
  const x = req.query || {}; const w = []; const a = [];
  if (isDate(x.desde)) { w.push('e.fecha>=?'); a.push(x.desde); }
  if (isDate(x.hasta)) { w.push('e.fecha<=?'); a.push(x.hasta); }
  const t = str(x.q, 60); if (t) { w.push('(p.apellido LIKE ? OR p.nombre LIKE ? OR p.dni LIKE ? OR (p.apellido||\' \'||p.nombre) LIKE ?)'); a.push(`%${t}%`, `%${t}%`, `%${t}%`, `%${t}%`); }
  if (num(x.professional_id)) { w.push('e.professional_id=?'); a.push(num(x.professional_id)); }
  const pis = str(x.pisada, 40); if (pis) { w.push('e.tipo_pisada LIKE ?'); a.push(`%${pis}%`); }
  const pie = str(x.pie, 40); if (pie) { w.push('(e.tipo_pie LIKE ? OR e.pie_der LIKE ? OR e.pie_izq LIKE ?)'); a.push(`%${pie}%`, `%${pie}%`, `%${pie}%`); }
  if (['pdf', 'manual', 'ficha', 'legacy'].includes(x.origen)) { w.push('e.origen=?'); a.push(x.origen); }
  if (['abierto', 'terminado'].includes(x.estado)) { w.push('e.estado=?'); a.push(x.estado); }
  const rows = q(`SELECT e.id,e.patient_id,e.fecha,e.tipo_pisada,e.tipo_pie,e.pie_der,e.pie_izq,e.peso,e.estatura,e.nro_calzado,e.observaciones,e.origen,e.estado,
      p.apellido||' '||p.nombre AS paciente, p.dni, pr.nombre AS profesional, (e.archivo IS NOT NULL) AS tiene_pdf
    FROM estudios e JOIN patients p ON p.id=e.patient_id LEFT JOIN professionals pr ON pr.id=e.professional_id
    ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY e.fecha DESC, e.id DESC LIMIT 501`, ...a);
  return { rows: rows.slice(0, 500), mas: rows.length > 500 };
}));app.post('/api/estudios/extraer', staff, pdfOnly, wrap(async (req, res) => {
  if (!req.file) throw httpErr(400, 'Subí un archivo PDF');
  checkPdf(req.file);
  const data = await extractStudy(fs.readFileSync(req.file.path));
  const dni = data.dni?.replace(/\D/g, '');
  const pac = dni ? q1('SELECT id, apellido, nombre, dni FROM patients WHERE dni=?', dni) : null;
  // el archivo queda en la carpeta con un token para adjuntarlo al guardar
  return { token: path.basename(req.file.path), nombre_archivo: req.file.originalname, datos: data, paciente: pac || null, texto_vacio: !data.texto };
}));
app.post('/api/estudios', staff, pdfOnly, wrap((req) => {
  const b = req.body || {};
  checkPdf(req.file);
  if (!q1('SELECT 1 FROM patients WHERE id=?', num(b.patient_id))) throw httpErr(400, 'Elegí el paciente');
  if (!isDate(b.fecha)) throw httpErr(400, 'Fecha inválida');
  let archivo = req.file ? path.basename(req.file.path) : null; let nombre = req.file?.originalname || null;
  if (!archivo && b.token) { // PDF ya subido en el paso de extracción
    const t = path.basename(String(b.token));
    if (/^[a-f0-9]{32}$/.test(t) && fs.existsSync(path.join(UPLOADS, t))) { archivo = t; nombre = str(b.nombre_archivo, 200); }
  }
  const prof = num(b.professional_id) || req.user.professional_id || null;
  const r = tx(() => {
    const x = run(`INSERT INTO estudios(patient_id,professional_id,fecha,tipo_pisada,tipo_pie,pie_der,pie_izq,peso,estatura,nro_calzado,observaciones,archivo,archivo_nombre,origen,created_by)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, b.patient_id, prof, b.fecha, str(b.tipo_pisada, 120), str(b.tipo_pie, 120), str(b.pie_der, 200), str(b.pie_izq, 200), num(b.peso), num(b.estatura), str(b.nro_calzado, 10), str(b.observaciones, 4000), archivo, nombre, archivo ? 'pdf' : 'manual', req.user.id);
    run('INSERT INTO atenciones(patient_id,professional_id,fecha,tipo,titulo,detalle,created_by) VALUES(?,?,?,?,?,?,?)', b.patient_id, prof, b.fecha, 'estudio_pisada', 'Estudio de la pisada',
      [b.tipo_pisada && `Pisada: ${b.tipo_pisada}`, b.tipo_pie && `Pie: ${b.tipo_pie}`, b.observaciones].filter(Boolean).join('\n') || null, req.user.id);
    return x;
  });
  return { id: Number(r.lastInsertRowid) };
}));
app.get('/api/estudios/:id/pdf', staff, (req, res) => {
  const e = q1('SELECT archivo, archivo_nombre FROM estudios WHERE id=?', req.params.id);
  if (!e || !e.archivo || !/^[a-f0-9]{32}$/.test(e.archivo)) return fail(res, 404, 'Sin archivo');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(e.archivo_nombre || 'estudio.pdf')}"`);
  fs.createReadStream(path.join(UPLOADS, e.archivo)).pipe(res);
});

require('./fichas')({ app, q, q1, run, tx, staff, admin, wrap, httpErr, num, str, bool, isDate, today });

// ---------- agenda y turnos ----------
const addMin = (hhmm, m) => { const t = Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)) + m; return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
const dow = (fecha) => new Date(`${fecha}T12:00:00`).getDay();
function slotsFor(prof, fecha) {
  if (!prof.dias.split(',').includes(String(dow(fecha)))) return [];
  if (q1('SELECT 1 FROM feriados WHERE fecha=?', fecha)) return [];
  const out = [];
  for (const [d, h] of JSON.parse(prof.franjas || '[]')) for (let t = d; addMin(t, prof.intervalo) <= h; t = addMin(t, prof.intervalo)) out.push(t);
  return out;
}
function freeSlots(prof, fecha) {
  const taken = new Set(q("SELECT hora FROM appointments WHERE professional_id=? AND fecha=? AND estado<>'cancelado'", prof.id, fecha).map((r) => r.hora));
  const now = new Date(); const hoy = today(); const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  return slotsFor(prof, fecha).filter((h) => !taken.has(h) && (fecha > hoy || (fecha === hoy && h > hm)));
}
// horarios ya tomados (futuros) para mostrarlos en gris; no expone datos de nadie
function takenSlots(prof, fecha) {
  const taken = new Set(q("SELECT hora FROM appointments WHERE professional_id=? AND fecha=? AND estado<>'cancelado'", prof.id, fecha).map((r) => r.hora));
  const now = new Date(); const hoy = today(); const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  return slotsFor(prof, fecha).filter((h) => taken.has(h) && (fecha > hoy || (fecha === hoy && h > hm)));
}
const dateRange = (from, days) => { const o = []; const d = new Date(`${from}T12:00:00`); for (let i = 0; i < days; i++) { o.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`); d.setDate(d.getDate() + 1); } return o; };

// Grilla de turnos libres (accesible a pacientes: no expone datos de otros pacientes)
app.get('/api/slots', needAuth, wrap((req) => {
  const prof = q1('SELECT * FROM professionals WHERE id=? AND activo=1', req.query.professional_id); if (!prof) throw httpErr(404, 'Profesional no encontrado');
  if (req.user.role === 'paciente' && !prof.reservable) throw httpErr(403, 'Profesional no disponible');
  const from = isDate(req.query.from) ? req.query.from : today();
  const days = Math.min(Number(req.query.days) || 7, 31);
  const max = Number(getSettings().dias_anticipacion_max) || 60;
  const limit = dateRange(today(), max + 1).pop();
  return dateRange(from, days).filter((f) => f >= today() && f <= limit && new Date(f + 'T12:00:00').getDay() !== 0).map((f) => ({ fecha: f, libres: freeSlots(prof, f), ocupados: takenSlots(prof, f) }));
}));

app.get('/api/agenda', staff, wrap((req) => {
  const { from, to } = req.query; if (!isDate(from) || !isDate(to) || to < from) throw httpErr(400, 'Rango inválido');
  const params = [from, to]; let w = ''; if (num(req.query.professional_id)) { w = ' AND t.professional_id=?'; params.push(Number(req.query.professional_id)); }
  return q(`SELECT t.id,t.fecha,t.hora,t.tipo,t.estado,t.observaciones,t.primera_vez,t.origen,t.professional_id,t.patient_id, (SELECT e.id FROM estudios e WHERE e.appointment_id=t.id AND e.origen='ficha') AS ficha_id, p.apellido||' '||p.nombre AS paciente, p.celular, p.telefono, p.obra_social, pr.nombre AS profesional
    FROM appointments t JOIN patients p ON p.id=t.patient_id JOIN professionals pr ON pr.id=t.professional_id WHERE t.fecha BETWEEN ? AND ?${w} AND t.estado<>'cancelado' ORDER BY t.fecha,t.hora`, ...params);
}));
app.get('/api/agenda/resumen', staff, wrap((req) => { // cantidad de turnos por dia (vista mes/ano)
  const { from, to } = req.query; if (!isDate(from) || !isDate(to)) throw httpErr(400, 'Rango inválido');
  const params = [from, to]; let w = ''; if (num(req.query.professional_id)) { w = ' AND professional_id=?'; params.push(Number(req.query.professional_id)); }
  return q(`SELECT fecha, COUNT(*) n FROM appointments WHERE fecha BETWEEN ? AND ? AND estado<>'cancelado'${w} GROUP BY fecha`, ...params);
}));
app.get('/api/agenda/libres', staff, wrap((req) => {
  const prof = q1('SELECT * FROM professionals WHERE id=?', req.query.professional_id); if (!prof) throw httpErr(404, 'Profesional no encontrado');
  if (!isDate(req.query.fecha)) throw httpErr(400, 'Fecha inválida');
  const taken = new Set(q("SELECT hora FROM appointments WHERE professional_id=? AND fecha=? AND estado<>'cancelado'", prof.id, req.query.fecha).map((r) => r.hora));
  return slotsFor(prof, req.query.fecha).filter((h) => !taken.has(h));
}));
const TIPOS_TURNO = ['estudio_pisada', 'pedicura', 'control', 'entrega_plantillas', 'otro'];
const TIPO_LABEL = { estudio_pisada: 'Estudio de la pisada', pedicura: 'Pedicuría / podología', control: 'Control', entrega_plantillas: 'Entrega de plantillas', otro: 'Consulta' };
function notifyTurno(id, tipo = 'confirmacion') {
  const t = q1(`SELECT t.*, pr.nombre AS profesional FROM appointments t JOIN professionals pr ON pr.id=t.professional_id WHERE t.id=?`, id);
  const p = q1('SELECT * FROM patients WHERE id=?', t.patient_id);
  notif.enviar(p, tipo, { fecha: t.fecha.split('-').reverse().join('/'), hora: t.hora, profesional: t.profesional, tipo: TIPO_LABEL[t.tipo] || 'Turno' }).catch((e) => console.error('notif', e.message));
}
function createAppointment(b, user, origen) {
  const prof = q1('SELECT * FROM professionals WHERE id=? AND activo=1', num(b.professional_id)); if (!prof) throw httpErr(400, 'Profesional inválido');
  if (!isDate(b.fecha) || !isHora(b.hora)) throw httpErr(400, 'Fecha u hora inválida');
  if (!q1('SELECT 1 FROM patients WHERE id=?', num(b.patient_id))) throw httpErr(400, 'Paciente inválido');
  const tipo = TIPOS_TURNO.includes(b.tipo) ? b.tipo : 'estudio_pisada';
  if (origen === 'paciente') {
    if (!freeSlots(prof, b.fecha).includes(b.hora)) throw httpErr(409, 'Ese horario ya no está disponible');
    const max = Number(getSettings().dias_anticipacion_max) || 60;
    if (b.fecha > dateRange(today(), max + 1).pop()) throw httpErr(400, 'Fecha demasiado lejana');
    if (q1("SELECT COUNT(*) n FROM appointments WHERE patient_id=? AND fecha>=? AND estado IN ('pendiente','confirmado')", b.patient_id, today()).n >= 3) throw httpErr(400, 'Ya tenés 3 turnos pendientes. Cancelá alguno o llamá a la clínica.');
  } else if (!slotsFor(prof, b.fecha).includes(b.hora) && !bool(b.sobreturno)) throw httpErr(400, 'Ese horario está fuera de la agenda del profesional (marcá sobreturno para forzarlo)');
  try {
    const r = run('INSERT INTO appointments(patient_id,professional_id,fecha,hora,tipo,estado,observaciones,primera_vez,origen,created_by) VALUES(?,?,?,?,?,?,?,?,?,?)',
      b.patient_id, prof.id, b.fecha, b.hora, tipo, origen === 'paciente' || b.confirmar ? 'confirmado' : 'pendiente', str(b.observaciones, 500), bool(b.primera_vez), origen, user.id);
    return Number(r.lastInsertRowid);
  } catch (e) { if (/UNIQUE/.test(e.message)) throw httpErr(409, 'Ese horario ya está ocupado'); throw e; }
}
app.post('/api/appointments', staff, wrap((req) => {
  const id = createAppointment(req.body || {}, req.user, 'operador');
  if (q1('SELECT estado FROM appointments WHERE id=?', id).estado === 'confirmado') notifyTurno(id);
  return { id };
}));
app.put('/api/appointments/:id', staff, wrap((req) => {
  const b = req.body || {}; const t = q1('SELECT * FROM appointments WHERE id=?', req.params.id); if (!t) throw httpErr(404, 'Turno no encontrado');
  const ESTADOS = ['pendiente', 'confirmado', 'en_espera', 'atendiendo', 'atendido', 'ausente', 'cancelado'];
  const estado = ESTADOS.includes(b.estado) ? b.estado : t.estado;
  if (estado === 'atendido' && q1("SELECT 1 FROM estudios WHERE appointment_id=? AND origen='ficha' AND estado='abierto'", t.id)) throw httpErr(409, 'Primero terminá y cerrá la ficha del estudio.');
  const fecha = b.fecha || t.fecha, hora = b.hora || t.hora, professional_id = num(b.professional_id) || t.professional_id;
  if (!isDate(fecha) || !isHora(hora)) throw httpErr(400, 'Fecha u hora inválida');
  try { run('UPDATE appointments SET fecha=?,hora=?,professional_id=?,estado=?,tipo=?,observaciones=? WHERE id=?', fecha, hora, professional_id, estado, TIPOS_TURNO.includes(b.tipo) ? b.tipo : t.tipo, 'observaciones' in b ? str(b.observaciones, 500) : t.observaciones, t.id); }
  catch (e) { if (/UNIQUE/.test(e.message)) throw httpErr(409, 'Ese horario ya está ocupado'); throw e; }
  if (estado === 'confirmado' && t.estado !== 'confirmado') notifyTurno(t.id);
  return { ok: true };
}));

// Portal del paciente
app.get('/api/mis-turnos', needAuth, wrap((req) => {
  if (req.user.role !== 'paciente') throw httpErr(403, 'Solo pacientes');
  return q(`SELECT t.id,t.fecha,t.hora,t.tipo,t.estado, pr.nombre AS profesional FROM appointments t JOIN professionals pr ON pr.id=t.professional_id WHERE t.patient_id=? ORDER BY t.fecha DESC, t.hora DESC LIMIT 30`, req.user.patient_id);
}));
app.post('/api/mis-turnos', needAuth, wrap((req) => {
  if (req.user.role !== 'paciente') throw httpErr(403, 'Solo pacientes');
  if (isDate(req.body?.fecha) && new Date(req.body.fecha + 'T12:00:00').getDay() === 0) throw httpErr(400, 'Los domingos no se atiende');
  throttle(`book:${req.user.id}`, 10, 60 * 60 * 1000);
  const b = { ...(req.body || {}), patient_id: req.user.patient_id }; if (!['estudio_pisada', 'pedicura', 'control'].includes(b.tipo)) b.tipo = 'estudio_pisada';
  const id = createAppointment(b, req.user, 'paciente'); notifyTurno(id); return { id };
}));
app.post('/api/mis-turnos/:id/cancelar', needAuth, wrap((req) => {
  if (req.user.role !== 'paciente') throw httpErr(403, 'Solo pacientes');
  const t = q1('SELECT * FROM appointments WHERE id=? AND patient_id=?', req.params.id, req.user.patient_id);
  if (!t || !['pendiente', 'confirmado'].includes(t.estado) || t.fecha < today()) throw httpErr(404, 'Turno no encontrado');
  run("UPDATE appointments SET estado='cancelado' WHERE id=?", t.id); return { ok: true };
}));
app.get('/api/mi-perfil', needAuth, wrap((req) => {
  if (req.user.role !== 'paciente') throw httpErr(403, 'Solo pacientes');
  const p = q1('SELECT apellido,nombre,dni,fecha_nac,direccion,localidad,celular,telefono,email,obra_social,diabetico,actividad_fisica,actividad_tipo,notificar FROM patients WHERE id=?', req.user.patient_id); return p;
}));
app.put('/api/mi-perfil', needAuth, wrap((req) => {
  if (req.user.role !== 'paciente') throw httpErr(403, 'Solo pacientes');
  const b = req.body || {};
  run('UPDATE patients SET direccion=?,localidad=?,celular=?,telefono=?,obra_social=?,diabetico=?,actividad_fisica=?,actividad_tipo=?,notificar=? WHERE id=?', str(b.direccion, 120), str(b.localidad, 80), str(b.celular, 40), str(b.telefono, 40), str(b.obra_social, 60), bool(b.diabetico), bool(b.actividad_fisica), str(b.actividad_tipo, 80), ['email', 'whatsapp', 'ambos'].includes(b.notificar) ? b.notificar : 'ambos', req.user.patient_id);
  return { ok: true };
}));

// ---------- recordatorios de renovacion de plantillas ----------
function dueRenewals() {
  const s = getSettings(); const ahead = Number(s.aviso_dias) || 15;
  return q(`SELECT p.id AS patient_id, p.apellido, p.nombre, p.email, p.celular, p.telefono, p.notificar, pl.id AS plantilla_id, pl.fecha_entrega, pl.renovar_meses, pl.ultimo_aviso,
      date(pl.fecha_entrega, '+' || pl.renovar_meses || ' months') AS vence
    FROM plantillas pl JOIN patients p ON p.id=pl.patient_id
    WHERE p.activo=1 AND pl.id = (SELECT id FROM plantillas WHERE patient_id=p.id ORDER BY fecha_entrega DESC, id DESC LIMIT 1)
      AND date(pl.fecha_entrega, '+' || pl.renovar_meses || ' months') <= date('now','localtime','+${ahead} days')
      AND (pl.ultimo_aviso IS NULL OR pl.ultimo_aviso < date('now','localtime','-60 days'))
      AND NOT EXISTS (SELECT 1 FROM appointments a WHERE a.patient_id=p.id AND a.fecha>=date('now','localtime') AND a.estado IN ('pendiente','confirmado'))
    ORDER BY vence LIMIT 500`);
}
async function sendRenewal(row) {
  const p = q1('SELECT * FROM patients WHERE id=?', row.patient_id);
  const r = await notif.enviar(p, 'renovacion', { entrega: row.fecha_entrega.split('-').reverse().join('/') });
  if (r.some((x) => x.estado === 'enviado' || x.estado === 'manual')) run('UPDATE plantillas SET ultimo_aviso=? WHERE id=?', today(), row.plantilla_id);
  return r;
}
app.get('/api/recordatorios', staff, wrap(() => dueRenewals()));
app.post('/api/recordatorios/enviar', staff, wrap(async (req) => {
  const row = dueRenewals().find((r) => r.plantilla_id === Number(req.body?.plantilla_id)) || (() => {
    const pl = q1('SELECT pl.id AS plantilla_id, pl.patient_id, pl.fecha_entrega FROM plantillas pl WHERE pl.id=?', req.body?.plantilla_id); return pl; })();
  if (!row) throw httpErr(404, 'No encontrado');
  return { resultados: await sendRenewal(row) };
}));
app.post('/api/recordatorios/enviar-todos', staff, wrap(async () => {
  let n = 0; for (const r of dueRenewals()) { await sendRenewal(r); n++; } return { enviados: n };
}));
app.get('/api/notificaciones', staff, wrap(() => q('SELECT n.*, p.apellido||\' \'||p.nombre AS paciente FROM notificaciones n LEFT JOIN patients p ON p.id=n.patient_id ORDER BY n.id DESC LIMIT 200')));

// Aviso un dia antes del turno (se ejecuta cada hora)
async function recordatoriosTurnos() {
  const d = new Date(); d.setDate(d.getDate() + 1); const manana = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  for (const t of q(`SELECT t.id FROM appointments t WHERE t.fecha=? AND t.estado IN ('pendiente','confirmado') AND NOT EXISTS (SELECT 1 FROM notificaciones n WHERE n.tipo='recordatorio:'||t.id)`, manana)) {
    const x = q1('SELECT t.*, pr.nombre AS profesional FROM appointments t JOIN professionals pr ON pr.id=t.professional_id WHERE t.id=?', t.id);
    const p = q1('SELECT * FROM patients WHERE id=?', x.patient_id);
    await notif.enviar(p, 'recordatorio', { fecha: x.fecha.split('-').reverse().join('/'), hora: x.hora, profesional: x.profesional, tipo: TIPO_LABEL[x.tipo] }, `recordatorio:${t.id}`);
  }
}

// ---------- estaticos ----------
// La pagina principal es la de pacientes; el personal entra por /personal
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public', 'paciente.html')));
app.get(['/personal', '/admin'], (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));
app.use('/api', (req, res) => fail(res, 404, 'No encontrado'));

// ---------- primer arranque ----------
function bootstrapAdmin() {
  if (q1('SELECT 1 FROM users WHERE role=\'admin\'')) return;
  const fija = process.env.ADMIN_PASSWORD; // en el hosting la clave del admin se define por variable de entorno
  if (fija) { run('INSERT INTO users(username,pass,role,nombre) VALUES(?,?,?,?)', 'admin', hashPass(fija), 'admin', 'Administrador'); return; }
  const pass = crypto.randomBytes(6).toString('base64url');
  run('INSERT INTO users(username,pass,role,nombre) VALUES(?,?,?,?)', 'admin', hashPass(pass), 'admin', 'Administrador');
  const msg = `Usuario inicial: admin\nContraseña inicial: ${pass}\n(Cambiela en Usuarios al ingresar y borre este archivo.)\n`;
  fs.writeFileSync(path.join(DATA_DIR, 'PRIMER_USUARIO.txt'), msg);
  console.log('\n=== ' + msg.replace(/\n/g, '\n    ') + '===\n');
}
bootstrapAdmin();
if (process.env.DEMO_SEED === '1') require('./seed-demo')(); // base de demostracion con datos inventados
app.listen(PORT, () => {
  console.log(`Turnos Ortopedia Neo en http://localhost:${PORT}  (pacientes: /paciente)`);
  // Los envios automaticos son opcionales (Configuracion) para no mandar mensajes masivos sin querer.
  const tick = async () => {
    const s = getSettings();
    try { if (s.auto_recordatorios === '1' && new Date().getHours() >= 9 && new Date().getHours() < 20) await recordatoriosTurnos(); } catch (e) { console.error('recordatorios', e.message); }
    try { if (s.auto_renovaciones === '1' && new Date().getHours() === 9) for (const r of dueRenewals()) await sendRenewal(r); } catch (e) { console.error('renovaciones', e.message); }
  };
  setInterval(tick, 3600 * 1000); setTimeout(tick, 15000);
});
