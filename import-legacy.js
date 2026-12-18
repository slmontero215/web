// Importa los datos del sistema viejo (Visual FoxPro) a la base nueva. SOLO LEE los .DBF, nunca los modifica.
// Uso: node import-legacy.js [carpeta_del_sistema_viejo]   (por defecto: la carpeta superior)
const path = require('path');
const { readDbf } = require('./dbf');
const { db, q, run, tx } = require('./db');

const DIR = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const T = (f) => readDbf(path.join(DIR, f)).rows;
const hhmm = (n) => { const s = String(Math.trunc(n || 0)).padStart(4, '0'); return `${s.slice(0, 2)}:${s.slice(2)}`; };
const side = (v) => ({ 1: 'izq', 2: 'der', 3: 'ambos' }[v] || '');
const cap = (s) => String(s || '').toLowerCase().replace(/(^|\s|\.)\S/g, (m) => m.toUpperCase()).trim();

if (q('SELECT COUNT(*) n FROM patients')[0].n > 0 && !process.argv.includes('--force')) {
  console.log('La base ya tiene pacientes. Para reimportar borre data/turnos.db o use --force (agrega duplicados).');
  process.exit(1);
}

const OBRAS = { 2: 'PAMI', 3: 'SEMPRE', 4: 'OSDE', 5: 'OSDOP', 6: 'Federada Salud', 7: 'ACA Salud', 8: 'Swiss Medical' };
const ESP_MED = { 1: 'Traumatólogo', 2: 'Neurólogo', 3: 'Cirujano general', 4: 'Cardiólogo', 5: 'Generalista', 6: 'Osteópata', 7: 'Kinesiólogo', 8: 'Pediatra', 9: 'Endocrinólogo' };
const ACT = { 1: 'Alta', 2: 'Media', 3: 'Baja' };
const USA = { 1: 'Usa', 2: 'No usa', 3: 'A veces' };

const personas = T('PACIENTES.DBF');
const turnos = T('TURNOS.DBF');
const cfg = T('CONFIGUROTURNOS.DBF');
const orto = T('ORTOPODOLOGICA.DBF');
const pod = T('podologica.DBF');
const stats = {};

tx(() => {
  // ---- Profesionales (tipo T) + horarios de CONFIGUROTURNOS
  const profMap = new Map();
  const profRows = personas.filter((r) => r.TIPOPERSON === 'T');
  const nroProf = new Set([...turnos.map((t) => t.NROPROFESI), ...cfg.map((c) => c.NROPROFESI)].filter(Boolean));
  for (const n of nroProf) {
    const r = profRows.find((x) => x.NROPACIENT === n);
    const c = cfg.find((x) => x.NROPROFESI === n);
    const mine = turnos.filter((t) => t.NROPROFESI === n && t.NROPACIENT);
    const ped = mine.filter((t) => t.ESTUDIO === 3 || t.ESPECIALID === 2).length;
    const tipo = mine.length && ped / mine.length > 0.5 ? 'pedicura' : 'ortesista';
    const franjas = [];
    if (c) {
      if (c.HORAMANIAN && c.HORAMANIA2) franjas.push([hhmm(c.HORAMANIAN), hhmm(c.HORAMANIA2)]);
      if (c.HORATARDED && c.HORATARDEH) franjas.push([hhmm(c.HORATARDED), hhmm(c.HORATARDEH)]);
      if (c.HORAMANIAN && !c.HORAMANIA2 && c.HORATARDED) franjas.length = 0, franjas.push([hhmm(c.HORAMANIAN), '12:30'], [hhmm(c.HORATARDED), hhmm(c.HORATARDEH || 2000)]);
    }
    const nombre = r ? `${cap(r.APELLIDO)} ${cap(r.NOMBRE)}`.trim() : `Profesional ${n}`;
    const res = run('INSERT INTO professionals(legacy_id,nombre,tipo,email,telefono,intervalo,dias,franjas) VALUES(?,?,?,?,?,?,?,?)',
      n, nombre, tipo, r?.EMAIL || null, r?.TELEFONOCE || r?.TELEFONOFI || null, c?.INTERVALO || 30, '1,2,3,4,5',
      JSON.stringify(franjas.length ? franjas : [['08:30', '12:00'], ['16:00', '20:00']]));
    profMap.set(n, Number(res.lastInsertRowid));
  }
  stats.profesionales = profMap.size;

  // ---- Medicos / kinesiologos derivantes
  const derMap = new Map();
  for (const r of personas.filter((x) => x.TIPOPERSON === 'M' || x.TIPOPERSON === 'K')) {
    if (/^A NINGUNO$/i.test(r.APELLIDO)) continue;
    const res = run('INSERT INTO derivantes(legacy_id,tipo,nombre,especialidad,telefono,email,activo) VALUES(?,?,?,?,?,?,?)',
      r.NROPACIENT, r.TIPOPERSON === 'K' ? 'kinesiologo' : 'medico', `${cap(r.APELLIDO)} ${cap(r.NOMBRE)}`.trim(),
      r.TIPOPERSON === 'K' ? 'Kinesiólogo' : null, r.TELEFONOCE || r.TELEFONOFI || null, r.EMAIL || null, r.ESTADOPACI === 0 ? 0 : 1);
    derMap.set(`${r.TIPOPERSON}${r.NROPACIENT}`, Number(res.lastInsertRowid));
  }
  stats.derivantes = derMap.size;

  // ---- Pacientes
  const patMap = new Map();
  const ins = db.prepare(`INSERT INTO patients(legacy_id,apellido,nombre,dni,sexo,fecha_nac,fecha_alta,direccion,localidad,provincia,cp,telefono,celular,email,
    obra_social,diabetico,actividad_fisica,usa_plantillas,profesion,observaciones,proxima_visita,notificar,activo) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  for (const r of personas.filter((x) => x.TIPOPERSON === 'P')) {
    const dni = r.NRODOCUMEN ? String(r.NRODOCUMEN) : null;
    const res = ins.run(r.NROPACIENT, cap(r.APELLIDO) || 'Sin apellido', cap(r.NOMBRE), dni, r.SEXO === 1 ? 'M' : r.SEXO === 2 ? 'F' : null,
      r.FECHANACIM, r.FECHAINGRE || r.FECHAPRIME, cap(r.DIRECCION), cap(r.LOCALIDAD), cap(r.PROVINCIA), r.CODPOSTAL || null,
      r.TELEFONOFI || null, r.TELEFONOCE || null, (r.EMAIL || '').toLowerCase() || null, OBRAS[r.OBRASOCIAL] || null,
      r.DIABETES === 2 ? 1 : 0, 0, USA[r.USAPLANTIL] || null, r.TRABAJOACT || null, r.OBSERVACIO || null,
      r.FECHAPROXI || null, 'ambos', r.ESTADOPACI === 0 ? 0 : 1);
    patMap.set(r.NROPACIENT, Number(res.lastInsertRowid));
  }
  stats.pacientes = patMap.size;

  // ---- Turnos (se omiten los bloqueos sin paciente)
  const apIns = db.prepare(`INSERT OR IGNORE INTO appointments(legacy_id,patient_id,professional_id,fecha,hora,tipo,estado,observaciones,primera_vez,origen)
    VALUES(?,?,?,?,?,?,?,?,?,'importado')`);
  const apMap = new Map();
  let skipped = 0;
  for (const t of turnos) {
    const pid = patMap.get(t.NROPACIENT), prid = profMap.get(t.NROPROFESI);
    if (!pid || !prid || !t.FECHATURNO) { skipped++; continue; }
    let estado = { 1: 'pendiente', 2: 'cancelado', 3: 'en_espera', 4: 'atendiendo', 5: 'atendido', 6: 'pendiente' }[t.ESTADOTURN] || 'pendiente';
    if (estado === 'pendiente' && t.CONFIRMADO === 2) estado = 'confirmado';
    if (t.ASISTIO === 2) estado = 'ausente';
    else if (t.ASISTIO === 1 && ['pendiente', 'confirmado'].includes(estado)) estado = 'atendido';
    if (t.FECHACANCE) estado = 'cancelado';
    const tipo = { 1: 'estudio_pisada', 2: 'control', 3: 'pedicura' }[t.ESTUDIO] || (t.ESPECIALID === 2 ? 'pedicura' : t.ESPECIALID === 1 ? 'estudio_pisada' : 'otro');
    const res = apIns.run(t.IDCLAVETUR, pid, prid, t.FECHATURNO, hhmm(t.HORATURNO), tipo, estado, t.OBSERVACIO || null, t.PRIMERAVIS === 1 ? 1 : 0);
    if (res.changes) apMap.set(t.IDCLAVETUR, Number(res.lastInsertRowid));
  }
  stats.turnos = apMap.size; stats.turnos_omitidos = skipped;

  // ---- Fichas ortopodologicas -> estudios + historia
  const esIns = db.prepare(`INSERT INTO estudios(legacy_id,patient_id,professional_id,fecha,tipo_pisada,tipo_pie,pie_der,pie_izq,peso,estatura,nro_calzado,observaciones,origen,datos)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,'legacy',?)`);
  const atIns = db.prepare(`INSERT INTO atenciones(legacy_id,patient_id,professional_id,appointment_id,derivante_id,fecha,tipo,titulo,detalle,datos) VALUES(?,?,?,?,?,?,?,?,?,?)`);
  let ne = 0, np = 0;
  for (const o of orto) {
    const pid = patMap.get(o.NROPACIENT); if (!pid || !o.FECHA) continue;
    const pisadas = [['Pronador', o.PRONADOR], ['Supinador', o.SUPINADOR], ['Neutro', o.NEUTRO]].filter(([, v]) => v).map(([n, v]) => `${n} (${side(v)})`);
    const pies = [['Cavo 1º', o.CAVO1], ['Cavo 2º', o.CAVO2], ['Cavo 3º', o.CAVO3], ['Normal', o.PIENORMAL], ['Plano 1º', o.PLANO], ['Plano 2º', o.PLANO1], ['Plano 3º', o.PLANO2]].filter(([, v]) => v).map(([n, v]) => `${n} (${side(v)})`);
    const tal = { 1: 'valgo', 2: 'neutro', 3: 'varo' };
    const der = [o.TALOSDEREC && `talón ${tal[o.TALOSDEREC] || ''}`, o.GENUSDEREC && `genu ${tal[o.GENUSDEREC] || ''}`].filter(Boolean).join(', ');
    const izq = [o.TALOSIZQUI && `talón ${tal[o.TALOSIZQUI] || ''}`, o.GENUSIZQUI && `genu ${tal[o.GENUSIZQUI] || ''}`].filter(Boolean).join(', ');
    const pr = profMap.get(o.NROPROFESI) || null;
    const res = esIns.run(o.IDCLAVEORT, pid, pr, o.FECHA, pisadas.join(', ') || null, pies.join(', ') || null, der || null, izq || null,
      o.PESO || null, o.ESTATURA || null, o.NROCALZADO ? String(o.NROCALZADO) : null, [o.DX && `Dx: ${o.DX}`, o.DOLOR && `Dolor: ${o.DOLOR}`, o.OBSERVACIO].filter(Boolean).join('\n') || null, JSON.stringify(o));
    ne++;
    const der_id = derMap.get(`M${o.NRODOCTOR}`) || null;
    atIns.run(o.IDCLAVEORT, pid, pr, apMap.get(o.IDCLAVETUR) || null, der_id, o.FECHA, 'estudio_pisada', 'Ficha ortopodológica',
      [pisadas.length && `Pisada: ${pisadas.join(', ')}`, pies.length && `Pie: ${pies.join(', ')}`, o.DX && `Dx: ${o.DX}`, o.OBSERVACIO].filter(Boolean).join('\n') || null, null);
  }
  for (const p of pod) {
    const pid = patMap.get(p.NROPACIENT); if (!pid || !p.FECHA) continue;
    atIns.run(p.IDCLAVEPOD, pid, profMap.get(p.NROPROFESI) || null, apMap.get(p.IDCLAVETUR) || null, null, p.FECHA, 'pedicura', 'Podología',
      [p.ANTECEDENT && `Antecedentes: ${p.ANTECEDENT}`, p.OBSERVACIO].filter(Boolean).join('\n') || null, JSON.stringify(p));
    np++;
  }
  stats.estudios = ne; stats.podologias = np;
  // Actividad fisica: se toma de la ficha mas reciente de cada paciente
  for (const o of [...orto].sort((a, b) => String(a.FECHA).localeCompare(String(b.FECHA)))) {
    const pid = patMap.get(o.NROPACIENT);
    if (pid && ACT[o.ACTIVIDADF]) run('UPDATE patients SET actividad_fisica=1, actividad_tipo=? WHERE id=?', `Intensidad ${ACT[o.ACTIVIDADF].toLowerCase()}`, pid);
  }

  // ---- Feriados
  for (const f of T('Feriados.dbf')) if (f.FECHA) run('INSERT OR IGNORE INTO feriados(fecha,nombre) VALUES(?,?)', f.FECHA, 'Feriado');

  // ---- Plantillas: pacientes que figuran como usuarios de plantillas, con la fecha de su ultimo estudio
  let nplant = 0;
  for (const [nro, pid] of patMap) {
    const r = personas.find((x) => x.TIPOPERSON === 'P' && x.NROPACIENT === nro); if (!r || r.USAPLANTIL !== 2) continue;
    const ultimo = q('SELECT MAX(fecha) f FROM estudios WHERE patient_id=?', pid)[0].f || r.FECHAULTIM;
    if (ultimo) { run('INSERT INTO plantillas(patient_id,fecha_entrega,renovar_meses,nota) VALUES(?,?,12,?)', pid, ultimo, 'Importado: fecha del último estudio'); nplant++; }
  }
  stats.plantillas = nplant;
});

console.log('Importación terminada:', stats);
