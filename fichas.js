// Ficha ortopodologica digital (estudio de la pisada): se abre al atender el turno y se cierra al terminar.
const LADOS = ['', 'izq', 'der', 'ambos'];
const ENUM = {
  temperatura: ['tibio', 'frio', 'caliente'], transpiracion: ['normal', 'regular', 'abundante'], presion: ['normal', 'baja', 'alta'],
  actividad_fisica: ['alta', 'media', 'baja'], usa_plantilla: ['usa', 'no usa', 'a veces'], pisada_tipo: ['estatico', 'dinamico'], talos: ['valgo', 'neutro', 'varo'],
};
const PIE_LABEL = { cavo1: 'Cavo 1º', cavo2: 'Cavo 2º', cavo3: 'Cavo 3º', normal: 'Normal', plano1: 'Plano 1º', plano2: 'Plano 2º', plano3: 'Plano 3º' };
const PIS_LABEL = { pronador: 'Pronador', neutro: 'Neutro', supinador: 'Supinador' };
const LADO_TXT = { izq: 'izq.', der: 'der.', ambos: 'ambos' };

module.exports = function fichas({ app, q, q1, run, tx, staff, admin, wrap, httpErr, num, str, bool, isDate, today }) {
  const limpiar = (d = {}) => {
    const o = {};
    for (const k of ['dolor', 'diabetes', 'entumecido', 'hormigueo', 'primeros_pasos', 'despereza', 'elonga', 'renovacion']) o[k] = bool(d[k]);
    const en = (k, list) => { o[k] = list.includes(d[k]) ? d[k] : ''; };
    en('temperatura', ENUM.temperatura); en('transpiracion', ENUM.transpiracion); en('presion', ENUM.presion);
    en('actividad_fisica', ENUM.actividad_fisica); en('usa_plantilla', ENUM.usa_plantilla); en('pisada_tipo', ENUM.pisada_tipo);
    for (const k of ['talos_izq', 'talos_der', 'genus_izq', 'genus_der']) en(k, ENUM.talos);
    for (const k of ['dolor_lugar', 'glucosa', 'actividad_laboral', 'dx']) o[k] = str(d[k], 200) || '';
    o.observaciones = str(d.observaciones, 4000) || '';
    o.proximo_estudio = isDate(d.proximo_estudio) ? d.proximo_estudio : '';
    o.pies = {}; for (const k of Object.keys(PIE_LABEL)) o.pies[k] = LADOS.includes(d.pies?.[k]) ? d.pies[k] : '';
    o.pisadas = {}; for (const k of Object.keys(PIS_LABEL)) o.pisadas[k] = LADOS.includes(d.pisadas?.[k]) ? d.pisadas[k] : '';
    return o;
  };
  const lista = (obj, lab) => Object.entries(obj).filter(([, v]) => v).map(([k, v]) => `${lab[k]} (${LADO_TXT[v]})`).join(', ');
  const lado = (t, g) => [t && `talón ${t}`, g && `genu ${g}`].filter(Boolean).join(', ');
  const resumen = (d) => ({ tipo_pisada: lista(d.pisadas, PIS_LABEL) || null, tipo_pie: lista(d.pies, PIE_LABEL) || null, pie_der: lado(d.talos_der, d.genus_der) || null, pie_izq: lado(d.talos_izq, d.genus_izq) || null });

  const getFicha = (id) => {
    const e = q1("SELECT * FROM estudios WHERE id=? AND origen='ficha'", id);
    if (!e) throw httpErr(404, 'Ficha no encontrada');
    return e;
  };
  const guardar = (e, b) => {
    if (e.estado !== 'abierto') throw httpErr(409, 'La ficha ya está cerrada');
    const d = limpiar(b.datos);
    const r = resumen(d);
    run(`UPDATE estudios SET fecha=?, professional_id=?, derivante_id=?, kinesiologo_id=?, peso=?, estatura=?, nro_calzado=?, tipo_pisada=?, tipo_pie=?, pie_der=?, pie_izq=?, observaciones=?, datos=? WHERE id=?`,
      isDate(b.fecha) ? b.fecha : e.fecha, num(b.professional_id) || e.professional_id, num(b.derivante_id), num(b.kinesiologo_id),
      num(b.peso), num(b.estatura), str(b.nro_calzado, 10), r.tipo_pisada, r.tipo_pie, r.pie_der, r.pie_izq, d.observaciones || null, JSON.stringify(d), e.id);
    // datos que tambien viven en la ficha del paciente
    run('UPDATE patients SET diabetico=?, actividad_fisica=?, actividad_tipo=COALESCE(NULLIF(?,\'\'),actividad_tipo), usa_plantillas=COALESCE(NULLIF(?,\'\'),usa_plantillas) WHERE id=?',
      d.diabetes, d.actividad_fisica ? 1 : 0, d.actividad_fisica ? `Intensidad ${d.actividad_fisica}` : '', { usa: 'Usa', 'no usa': 'No usa', 'a veces': 'A veces' }[d.usa_plantilla] || '', e.patient_id);
    return d;
  };

  // Abre (o recupera) la ficha de un turno o de un paciente. Al abrirla desde un turno, este pasa a "atendiendo".
  app.post('/api/fichas', staff, wrap((req) => {
    const b = req.body || {}; let patient = num(b.patient_id); let appt = null;
    if (num(b.appointment_id)) {
      appt = q1('SELECT * FROM appointments WHERE id=?', b.appointment_id);
      if (!appt) throw httpErr(404, 'Turno no encontrado');
      patient = appt.patient_id;
      const ex = q1("SELECT id FROM estudios WHERE appointment_id=? AND origen='ficha'", appt.id);
      if (ex) return { id: ex.id };
    }
    const pat = q1('SELECT * FROM patients WHERE id=?', patient);
    if (!pat) throw httpErr(400, 'Paciente inválido');
    if (!appt) { const ab = q1("SELECT id FROM estudios WHERE patient_id=? AND origen='ficha' AND estado='abierto'", patient); if (ab) return { id: ab.id }; }
    const ultima = q1("SELECT peso,estatura,nro_calzado FROM estudios WHERE patient_id=? AND peso IS NOT NULL ORDER BY fecha DESC, id DESC LIMIT 1", patient);
    const base = limpiar({ diabetes: pat.diabetico, actividad_laboral: pat.profesion, usa_plantilla: { Usa: 'usa', 'No usa': 'no usa', 'A veces': 'a veces' }[pat.usa_plantillas] });
    const prof = num(b.professional_id) || appt?.professional_id || req.user.professional_id || null;
    const out = tx(() => {
      const r = run(`INSERT INTO estudios(patient_id,professional_id,fecha,peso,estatura,nro_calzado,origen,estado,appointment_id,datos,created_by) VALUES(?,?,?,?,?,?, 'ficha','abierto',?,?,?)`,
        patient, prof, appt?.fecha || today(), ultima?.peso || null, ultima?.estatura || null, ultima?.nro_calzado || null, appt?.id || null, JSON.stringify(base), req.user.id);
      if (appt && ['pendiente', 'confirmado', 'en_espera'].includes(appt.estado)) run("UPDATE appointments SET estado='atendiendo' WHERE id=?", appt.id);
      return Number(r.lastInsertRowid);
    });
    return { id: out };
  }));

  app.get('/api/fichas/:id', staff, wrap((req) => {
    const e = getFicha(req.params.id);
    const p = q1('SELECT id,apellido,nombre,dni,sexo,fecha_nac,fecha_alta,direccion,localidad,provincia,celular,telefono,email,obra_social,diabetico FROM patients WHERE id=?', e.patient_id);
    return {
      ficha: { id: e.id, estado: e.estado, fecha: e.fecha, professional_id: e.professional_id, derivante_id: e.derivante_id, kinesiologo_id: e.kinesiologo_id, peso: e.peso, estatura: e.estatura, nro_calzado: e.nro_calzado, cerrado_at: e.cerrado_at, appointment_id: e.appointment_id, datos: limpiar(JSON.parse(e.datos || '{}')) },
      paciente: p,
      derivantes: q('SELECT id,nombre,tipo FROM derivantes WHERE activo=1 ORDER BY nombre'),
      ultima_visita: q1('SELECT MAX(fecha) f FROM estudios WHERE patient_id=? AND id<>? AND estado=\'terminado\'', e.patient_id, e.id)?.f || null,
    };
  }));

  app.put('/api/fichas/:id', staff, wrap((req) => { guardar(getFicha(req.params.id), req.body || {}); return { ok: true }; }));

  // Terminar: guarda, cierra la ficha, registra en la historia clinica y deja el turno como "terminado"
  app.post('/api/fichas/:id/cerrar', staff, wrap((req) => {
    const e0 = getFicha(req.params.id); const b = req.body || {};
    return tx(() => {
      const d = guardar(e0, b);
      const e = getFicha(e0.id);
      if (!lista(d.pies, PIE_LABEL) && !lista(d.pisadas, PIS_LABEL)) throw httpErr(400, 'Para terminar, indicá al menos el tipo de pie o el tipo de pisada.');
      const detalle = [e.tipo_pisada && `Pisada: ${e.tipo_pisada}`, e.tipo_pie && `Pie: ${e.tipo_pie}`, e.pie_der && `Der.: ${e.pie_der}`, e.pie_izq && `Izq.: ${e.pie_izq}`, d.dx && `Dx: ${d.dx}`, d.dolor && `Dolor: ${d.dolor_lugar || 'sí'}`, d.observaciones].filter(Boolean).join('\n');
      run('DELETE FROM atenciones WHERE datos=?', `ficha:${e.id}`);
      run(`INSERT INTO atenciones(patient_id,professional_id,appointment_id,derivante_id,fecha,tipo,titulo,detalle,datos,proxima_visita,created_by) VALUES(?,?,?,?,?, 'estudio_pisada','Ficha ortopodológica',?,?,?,?)`,
        e.patient_id, e.professional_id, e.appointment_id, e.derivante_id, e.fecha, detalle || null, `ficha:${e.id}`, d.proximo_estudio || null, req.user.id);
      if (d.proximo_estudio) run('UPDATE patients SET proxima_visita=? WHERE id=?', d.proximo_estudio, e.patient_id);
      run("UPDATE estudios SET estado='terminado', cerrado_at=datetime('now','localtime') WHERE id=?", e.id);
      if (e.appointment_id) run("UPDATE appointments SET estado='atendido' WHERE id=?", e.appointment_id);
      return { ok: true };
    });
  }));

  app.post('/api/fichas/:id/reabrir', admin, wrap((req) => {
    const e = getFicha(req.params.id);
    tx(() => {
      run("UPDATE estudios SET estado='abierto', cerrado_at=NULL WHERE id=?", e.id);
      run('DELETE FROM atenciones WHERE datos=?', `ficha:${e.id}`);
      if (e.appointment_id) run("UPDATE appointments SET estado='atendiendo' WHERE id=?", e.appointment_id);
    });
    return { ok: true };
  }));
};
