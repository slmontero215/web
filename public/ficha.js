// Ficha ortopodologica digital (estudio de la pisada). Se abre al iniciar la atencion de un turno y se cierra al terminar.
const FIMG = '/img/';
const F_PIES = [['cavo1', 'Cavo 1º', 'piecavo1'], ['cavo2', 'Cavo 2º', 'piecavo2'], ['cavo3', 'Cavo 3º', 'piecavo3'], ['normal', 'Normal', 'pienormal'], ['plano1', 'Plano 1º', 'pieplano1'], ['plano2', 'Plano 2º', 'plano3grado'], ['plano3', 'Plano 3º', 'plano4grado']];
const F_PIS = [['pronador', 'Pronador', 'pronador'], ['neutro', 'Neutro', 'neutro'], ['supinador', 'Supinador', 'supinador']];
const edadDe = (f) => { if (!f) return ''; const n = parse(f), h = new Date(); let e = h.getFullYear() - n.getFullYear(); if (h < new Date(h.getFullYear(), n.getMonth(), n.getDate())) e--; return e >= 0 && e < 120 ? e : ''; };
const SINO = [[0, 'No'], [1, 'Sí']];

// Tarjeta con las imagenes del pie izquierdo / derecho que se tocan para marcarlas
function pieCard(grupo, k, label, base, valor, izq, der) {
  const has = (l) => valor === 'ambos' || valor === l;
  return `<div class="fcard" data-g="${grupo}" data-k="${k}"><b>${label}</b><div class="feet">
    <button type="button" class="foot ${has('izq') ? 'on' : ''}" data-l="izq" title="Pie izquierdo"><img src="${FIMG}${izq}" alt=""><span>Izq.</span></button>
    <button type="button" class="foot ${has('der') ? 'on' : ''}" data-l="der" title="Pie derecho"><img src="${FIMG}${der}" alt=""><span>Der.</span></button></div></div>`;
}

async function nuevaFicha(pac) {
  const abrir = guard(async (id) => { const r = await api('/fichas', 'POST', { patient_id: id }); abrirFicha(r.id); });
  if (pac) return abrir(pac.id);
  const m = modal(`<h2>Nueva ficha de la pisada</h2><div id="pp"></div><div class="row end" style="margin-top:14px"><button class="btn sec" data-close>Cancelar</button><button class="btn ver" id="go">Abrir ficha</button></div>`);
  patientPicker($('#pp', m.el));
  m.$('#go').onclick = () => { const id = $('[name=patient_id]', m.el).value; if (!id) { toast('Elegí un paciente de la lista', true); return; } m.close(); abrir(id); };
}

async function abrirFicha(id) {
  const volver = S.view === 'pacientes' && S.fichaOrigen ? 'pacientes' : S.view;
  const r = await api(`/fichas/${id}`); const f = r.ficha, p = r.paciente, d = f.datos; const ro = f.estado !== 'abierto';
  const profs = S.profs.filter((x) => x.tipo === 'ortesista' || x.tipo === 'otro' || x.id === f.professional_id);
  const medicos = r.derivantes.filter((x) => x.tipo === 'medico'), kines = r.derivantes.filter((x) => x.tipo === 'kinesiologo');
  const sel = (name, list, val, blank = '—') => `<select name="${name}">${opts(list, val, blank)}</select>`;
  const sn = (name, val) => `<select name="${name}">${opts(SINO, val ? 1 : 0)}</select>`;
  const fld = (l, h) => `<div><label>${l}</label>${h}</div>`;
  const tal = (name, v, pref, lado) => `<div class="tg"><label>${name}</label><select name="${pref}_${lado}" data-prev="${pref}">${opts([['valgo', 'Valgo'], ['neutro', 'Neutro'], ['varo', 'Varo']], v, '—')}</select><img class="tprev" alt="" ${v ? `src="${FIMG}${pref === 'genus' ? 'genus' : ''}${v === 'neutro' ? 'normal' : v}${lado === 'izq' ? 'izquierdo' : 'derecho'}.jpg"` : 'hidden'}></div>`;

  main().innerHTML = `<div class="row noprint" style="margin-bottom:10px"><button class="btn sec sm" id="vol">← Volver</button><span class="grow"></span>
    <span class="badge ${ro ? 'b-atendido' : 'b-atendiendo'}">${ro ? 'Ficha terminada' + (f.cerrado_at ? ' · ' + esc(f.cerrado_at) : '') : 'Atendiendo · ficha abierta'}</span></div>
  <div class="card"><div class="row"><div class="grow"><h2 style="margin:0">Ficha ortopodológica — ${esc(p.apellido)} ${esc(p.nombre)}</h2>
    <div class="small mut">DNI ${esc(p.dni || '—')} · ${edadDe(p.fecha_nac) ? edadDe(p.fecha_nac) + ' años · ' : ''}${esc(p.sexo === 'F' ? 'Femenino' : p.sexo === 'M' ? 'Masculino' : '')} · ${esc(p.celular || p.telefono || 'sin teléfono')} · ${esc(p.localidad || '')} · ${esc(p.obra_social || 'sin obra social')}</div>
    <div class="small mut">Último estudio terminado: ${fmtFecha(r.ultima_visita)}</div></div>
    <div style="min-width:160px"><label>Fecha</label><input type="date" name="fecha" value="${esc(f.fecha)}"></div>
    <div style="min-width:200px"><label>Profesional</label>${sel('professional_id', profs.map((x) => [x.id, x.nombre]), f.professional_id)}</div></div></div>

  <form id="ff"><fieldset ${ro ? 'disabled' : ''} class="fset">
  <div class="card"><h3>Datos del paciente</h3><div class="grid">
    ${fld('Peso (kg)', `<input name="peso" type="number" step="0.1" value="${esc(f.peso)}">`)}${fld('Estatura (m)', `<input name="estatura" type="number" step="0.01" value="${esc(f.estatura)}">`)}${fld('N° calzado', `<input name="nro_calzado" value="${esc(f.nro_calzado)}">`)}
    ${fld('Actividad física', sel('actividad_fisica', [['alta', 'Alta'], ['media', 'Media'], ['baja', 'Baja']], d.actividad_fisica, 'Ninguna'))}${fld('Actividad laboral', `<input name="actividad_laboral" value="${esc(d.actividad_laboral)}">`)}
    ${fld('Plantilla', sel('usa_plantilla', [['usa', 'Usa'], ['no usa', 'No usa'], ['a veces', 'A veces']], d.usa_plantilla))}${fld('Renovación', sn('renovacion', d.renovacion))}</div></div>

  <div class="card"><h3>Estado clínico</h3><div class="grid">
    ${fld('Dolor', sn('dolor', d.dolor))}${fld('Lugar del dolor', `<input name="dolor_lugar" value="${esc(d.dolor_lugar)}">`)}
    ${fld('Temperatura', sel('temperatura', [['tibio', 'Tibio'], ['frio', 'Frío'], ['caliente', 'Caliente']], d.temperatura))}${fld('Transpiración', sel('transpiracion', [['normal', 'Normal'], ['regular', 'Regular'], ['abundante', 'Abundante']], d.transpiracion))}
    ${fld('Presión', sel('presion', [['normal', 'Normal'], ['baja', 'Baja'], ['alta', 'Alta']], d.presion))}${fld('Diabetes', sn('diabetes', d.diabetes))}${fld('Glucosa', `<input name="glucosa" value="${esc(d.glucosa)}">`)}
    ${fld('Entumecido', sn('entumecido', d.entumecido))}${fld('Hormigueo', sn('hormigueo', d.hormigueo))}${fld('Cuestan 1º pasos', sn('primeros_pasos', d.primeros_pasos))}${fld('Despereza', sn('despereza', d.despereza))}${fld('Elonga', sn('elonga', d.elonga))}</div></div>

  <div class="card"><h3>Talos y genus</h3><div class="tgrid">${tal('Talos izq.', d.talos_izq, 'talos', 'izq')}${tal('Talos der.', d.talos_der, 'talos', 'der')}${tal('Genus izq.', d.genus_izq, 'genus', 'izq')}${tal('Genus der.', d.genus_der, 'genus', 'der')}</div></div>

  <div class="card"><h3>Tipo de pie</h3><p class="small mut" style="margin-top:-6px">Tocá la imagen del pie que corresponde (izquierdo, derecho o ambos).</p><div class="fgrid">
    ${F_PIES.map(([k, l, b]) => pieCard('pies', k, l, b, d.pies[k], `${b}izquierdo.jpg`, `${b}derecho.jpg`)).join('')}</div></div>

  <div class="card"><h3>Pisada</h3><div class="grid" style="max-width:320px;margin-bottom:10px">${fld('Tipo de pisada', sel('pisada_tipo', [['estatico', 'Estática'], ['dinamico', 'Dinámica']], d.pisada_tipo))}</div>
    <div class="fgrid">${F_PIS.map(([k, l, b]) => pieCard('pisadas', k, l, b, d.pisadas[k], `${b}izq.jpg`, `${b}der.jpg`)).join('')}</div></div>

  <div class="card"><h3>Derivación y cierre</h3><div class="grid">
    ${fld('Médico que deriva', sel('derivante_id', medicos.map((x) => [x.id, x.nombre]), f.derivante_id))}${fld('Kinesiólogo/a', sel('kinesiologo_id', kines.map((x) => [x.id, x.nombre]), f.kinesiologo_id))}
    ${fld('Diagnóstico (Dx)', `<input name="dx" value="${esc(d.dx)}">`)}${fld('Próximo estudio', `<input type="date" name="proximo_estudio" value="${esc(d.proximo_estudio)}">`)}
    <div class="full"><label>Observaciones</label><textarea name="observaciones" rows="4">${esc(d.observaciones)}</textarea></div></div></div></fieldset></form>

  <div class="fbar noprint">${ro ? `<span class="mut">La ficha está cerrada y no se puede modificar.</span><span class="grow"></span>${esAdmin() ? '<button class="btn sec" id="reab">Reabrir ficha</button>' : ''}<button class="btn sec" onclick="print()">Imprimir</button>`
    : '<span class="mut small">Los cambios no se guardan solos: usá “Guardar borrador” o “Terminar”.</span><span class="grow"></span><button class="btn sec" id="gua">Guardar borrador</button><button class="btn ver" id="fin">✔ Terminar y cerrar ficha</button>'}</div>`;

  const estado = { pies: { ...d.pies }, pisadas: { ...d.pisadas } };
  $$('.fcard').forEach((c) => $$('.foot', c).forEach((b) => b.onclick = () => {
    if (ro) return; b.classList.toggle('on');
    const izq = $('[data-l=izq]', c).classList.contains('on'), der = $('[data-l=der]', c).classList.contains('on');
    estado[c.dataset.g][c.dataset.k] = izq && der ? 'ambos' : izq ? 'izq' : der ? 'der' : '';
  }));
  $$('select[data-prev]').forEach((s) => s.onchange = () => {
    const img = $('.tprev', s.parentElement); if (!s.value) { img.hidden = true; return; }
    const lado = s.name.endsWith('izq') ? 'izquierdo' : 'derecho'; img.src = `${FIMG}${s.dataset.prev === 'genus' ? 'genus' : ''}${s.value === 'neutro' ? 'normal' : s.value}${lado}.jpg`; img.hidden = false;
  });
  const recoger = () => {
    const x = formData($('#ff')); const cab = { fecha: $('[name=fecha]').value, professional_id: $('[name=professional_id]').value };
    return { ...cab, derivante_id: x.derivante_id, kinesiologo_id: x.kinesiologo_id, peso: x.peso, estatura: x.estatura, nro_calzado: x.nro_calzado, datos: { ...x, pies: estado.pies, pisadas: estado.pisadas } };
  };
  $('#vol').onclick = () => go(volver === 'pacientes' ? 'pacientes' : volver, volver === 'pacientes' ? p.id : undefined);
  if (!ro) {
    $('#gua').onclick = guard(async () => { await api(`/fichas/${id}`, 'PUT', recoger()); toast('Borrador guardado'); });
    $('#fin').onclick = guard(async () => {
      if (!confirm('¿Terminar la atención y cerrar la ficha? Después no se podrá modificar.')) return;
      await api(`/fichas/${id}/cerrar`, 'POST', recoger()); toast('Ficha terminada. El turno quedó como terminado.');
      go(volver === 'pacientes' ? 'pacientes' : volver, volver === 'pacientes' ? p.id : undefined);
    });
  } else if ($('#reab')) $('#reab').onclick = guard(async () => { if (!confirm('¿Reabrir la ficha para corregirla?')) return; await api(`/fichas/${id}/reabrir`, 'POST'); abrirFicha(id); });
  window.scrollTo(0, 0);
}
