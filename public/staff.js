// Panel del personal (operadores, profesionales, administrador)
const S = { user: null, profs: [], view: 'agenda', ag: { modo: 'dia', fecha: hoy(), prof: '' } };
const app = $('#app');
const esAdmin = () => S.user.role === 'admin';

// ---------- arranque / login ----------
async function boot() {
  const me = await api('/me');
  if (!me.user) return loginView();
  if (me.user.role === 'paciente') { location.href = '/paciente'; return; }
  S.user = me.user; S.profs = await api('/professionals');
  shell(); go(S.view);
}
function loginView() {
  app.innerHTML = `<div class="login card"><img src="/logo.jpg" alt="Ortopedia Neo"><h2 style="text-align:center">Ingreso del personal</h2>
  <form id="f"><div style="margin-bottom:10px"><label>Usuario</label><input name="username" autocomplete="username" required autofocus></div>
  <div style="margin-bottom:14px"><label>Contraseña</label><input name="password" type="password" autocomplete="current-password" required></div>
  <button class="btn" style="width:100%">Ingresar</button></form>
  <p class="small mut" style="text-align:center;margin-top:14px">¿Sos paciente? <a href="/paciente">Pedí tu turno acá</a></p></div>`;
  $('#f').addEventListener('submit', guard(async (e) => { e.preventDefault(); await api('/login', 'POST', formData(e.target)); boot(); }));
}
const NAV = [['agenda', 'Agenda'], ['pacientes', 'Pacientes'], ['podologias', 'Podologías'], ['estudios', 'Estudios'], ['profesionales', 'Profesionales'], ['recordatorios', 'Recordatorios'], ['usuarios', 'Usuarios', 1], ['config', 'Configuración', 1]];
function shell() {
  app.innerHTML = `<header class="top"><img src="/logo.jpg" alt="Neo Ortopedia"><nav class="tabs">${NAV.filter((n) => !n[2] || esAdmin()).map(([k, l]) => `<button data-v="${k}">${l}</button>`).join('')}</nav>
  <span class="sp"></span><span class="who">${esc(S.user.nombre)} · ${esc(S.user.role)}</span><button class="btn sec sm" id="pw">Mi clave</button><button class="btn sec sm" id="out">Salir</button></header><main id="main"></main>`;
  $$('nav.tabs button').forEach((b) => b.addEventListener('click', () => go(b.dataset.v)));
  $('#out').onclick = guard(async () => { await api('/logout', 'POST'); location.reload(); });
  $('#pw').onclick = () => {
    const m = modal(`<h2>Cambiar mi contraseña</h2><form><div class="grid"><div><label>Actual</label><input name="actual" type="password" required></div><div><label>Nueva (mín. 8)</label><input name="nueva" type="password" minlength="8" required></div></div>
      <div class="row end" style="margin-top:14px"><button type="button" class="btn sec" data-close>Cancelar</button><button class="btn">Guardar</button></div></form>`);
    $('form', m.el).addEventListener('submit', guard(async (e) => { e.preventDefault(); await api('/me/password', 'POST', formData(e.target)); m.close(); toast('Contraseña actualizada'); }));
  };
}
const VIEWS = { agenda: vAgenda, pacientes: vPacientes, podologias: vPodologias, estudios: vEstudios, profesionales: vProfesionales, recordatorios: vRecordatorios, usuarios: vUsuarios, config: vConfig };
function go(v, arg) {
  clearInterval(S.refresh);
  S.view = v; $$('nav.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
  guard(VIEWS[v])(arg);
}
const main = () => $('#main');
const profOpts = (sel, blank, filtro) => opts(S.profs.filter((p) => !filtro || p.tipo === filtro).map((p) => [p.id, p.nombre]), sel, blank);

// ---------- buscador de pacientes reutilizable ----------
function patientPicker(container, onPick, inicial) {
  container.innerHTML = `<label>Paciente (apellido, nombre o DNI)</label><input class="pp-q" placeholder="Escribí para buscar…" autocomplete="off"><div class="found" hidden></div><input type="hidden" name="patient_id">`;
  const inp = $('.pp-q', container), box = $('.found', container), hid = $('[name=patient_id]', container); let timer;
  const pick = (p) => { hid.value = p.id; inp.value = `${p.apellido} ${p.nombre}${p.dni ? ' · DNI ' + p.dni : ''}`; box.hidden = true; onPick?.(p); };
  if (inicial) pick(inicial);
  inp.addEventListener('input', () => {
    hid.value = ''; clearTimeout(timer);
    if (inp.value.trim().length < 2) { box.hidden = true; return; }
    timer = setTimeout(guard(async () => {
      const rows = await api(`/patients?q=${encodeURIComponent(inp.value.trim())}`);
      box.hidden = false; box.innerHTML = rows.length ? rows.slice(0, 12).map((p, i) => `<div data-i="${i}">${esc(p.apellido)} ${esc(p.nombre)} <span class="mut small">${p.dni ? 'DNI ' + esc(p.dni) : ''} ${esc(p.celular || p.telefono || '')}</span></div>`).join('') : '<div class="mut">Sin resultados</div>';
      $$('div[data-i]', box).forEach((d) => d.addEventListener('click', () => pick(rows[d.dataset.i])));
    }), 250);
  });
}

// ============ AGENDA ============
async function vAgenda() {
  const a = S.ag;
  main().innerHTML = `<div class="card noprint"><div class="row">
    <div class="tabs2" style="margin:0;border:0">${[['dia', 'Día'], ['mes', 'Mes'], ['anio', 'Año']].map(([k, l]) => `<button data-m="${k}" class="${a.modo === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    <button class="btn sec sm" id="prev">◀</button><button class="btn sec sm" id="hoy">Hoy</button><button class="btn sec sm" id="next">▶</button>
    <input type="date" id="fd" value="${a.fecha}" style="width:auto"><select id="fp" style="width:auto">${profOpts(a.prof, 'Todos los profesionales')}</select>
    <span class="grow"></span><button class="btn ver" id="nt">+ Nuevo turno</button><button class="btn sec" onclick="print()">Imprimir</button></div></div>
    <h2 id="tit"></h2><div id="ag"></div>`;
  $$('[data-m]').forEach((b) => b.onclick = () => { a.modo = b.dataset.m; vAgenda(); });
  const step = (n) => { const d = parse(a.fecha); if (a.modo === 'dia') { d.setDate(d.getDate() + n); if (d.getDay() === 0) d.setDate(d.getDate() + n); } else if (a.modo === 'mes') { d.setDate(1); d.setMonth(d.getMonth() + n); } else d.setFullYear(d.getFullYear() + n); a.fecha = iso(d); vAgenda(); };
  $('#prev').onclick = () => step(-1); $('#next').onclick = () => step(1); $('#hoy').onclick = () => { a.fecha = hoy(); vAgenda(); };
  $('#fd').onchange = (e) => { if (e.target.value) { a.fecha = e.target.value; vAgenda(); } };
  $('#fp').onchange = (e) => { a.prof = e.target.value; vAgenda(); };
  $('#nt').onclick = () => nuevoTurno({ fecha: a.fecha, professional_id: a.prof });
  await ({ dia: agDia, mes: agMes, anio: agAnio }[a.modo])();
}
function slotsDe(p, fecha) {
  if (!p.dias.split(',').includes(String(parse(fecha).getDay()))) return [];
  const out = [];
  for (const [d, h] of JSON.parse(p.franjas || '[]')) { let t = Number(d.slice(0, 2)) * 60 + Number(d.slice(3)); const fin = Number(h.slice(0, 2)) * 60 + Number(h.slice(3)); for (; t + p.intervalo <= fin; t += p.intervalo) out.push(`${pad(Math.floor(t / 60))}:${pad(t % 60)}`); }
  return out;
}
async function agDia() {
  const a = S.ag; const f = a.fecha; $('#tit').textContent = `${DIAS[parse(f).getDay()]} ${parse(f).getDate()} de ${MESES[parse(f).getMonth()]} de ${parse(f).getFullYear()}`;
  const profs = S.profs.filter((p) => !a.prof || String(p.id) === String(a.prof));
  const rows = await api(`/agenda?from=${f}&to=${f}${a.prof ? `&professional_id=${a.prof}` : ''}`);
  const horas = new Set(rows.map((r) => r.hora)); profs.forEach((p) => slotsDe(p, f).forEach((h) => horas.add(h)));
  const hs = [...horas].sort();
  if (!hs.length) { $('#ag').innerHTML = '<div class="card mut">Sin horarios de atención para este día.</div>'; return; }
  const cell = (p, h) => {
    const ts = rows.filter((r) => r.professional_id === p.id && r.hora === h);
    if (ts.length) return ts.map((t) => `<button class="turno ${t.estado}" data-t="${t.id}"><b>${esc(t.paciente)}</b><span class="small">${esc(TIPOS[t.tipo] || '')}${t.obra_social ? ' · ' + esc(t.obra_social) : ''}</span>${a.prof ? '' : `<span class="small pl">👤 ${esc(t.profesional)}</span>`} ${etiquetaEstado(t.estado)}</button>`).join('');
    return slotsDe(p, f).includes(h) ? `<button class="slot" data-n="${p.id}|${h}">libre</button>` : '';
  };
  const esHoy = f === hoy();
  const estadoProf = (p) => {
    if (!esHoy) return '';
    const at = rows.find((r) => r.professional_id === p.id && r.estado === 'atendiendo'); const esp = rows.filter((r) => r.professional_id === p.id && r.estado === 'en_espera').length;
    return `<br>${at ? `<span class="pstat busy" title="${esc(at.paciente)}">● Atendiendo a ${esc(at.paciente.split(' ')[0])}</span>` : '<span class="pstat free">● Libre</span>'}${esp ? `<span class="pstat wait">${esp} esperando</span>` : ''}`;
  };
  $('#ag').innerHTML = panelSala(rows, esHoy) + `<div class="agenda"><table><thead><tr><th></th>${profs.map((p) => `<th class="pth ${a.prof ? 'sel' : ''}" data-pf="${p.id}" title="${a.prof ? 'Tocá para ver todos los profesionales' : 'Tocá para ver solo los turnos de ' + esc(p.nombre)}">${avatar(p, 'sm')}<br>${esc(p.nombre)}${estadoProf(p)}${a.prof ? '<br><span class="vt">✕ ver todos</span>' : ''}</th>`).join('')}</tr></thead><tbody>${hs.map((h) => `<tr class="${h.endsWith(':00') ? 'hora' : ''}"><td class="h">${h}</td>${profs.map((p) => `<td>${cell(p, h)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
  <p class="small mut">${rows.length} turno(s) en el día.</p>`;
  $$('[data-t]').forEach((b) => b.onclick = () => verTurno(rows.find((r) => r.id === Number(b.dataset.t))));
  $$('[data-n]').forEach((b) => b.onclick = () => { const [p, h] = b.dataset.n.split('|'); nuevoTurno({ fecha: f, professional_id: p, hora: h }); });
  $$('[data-pf]').forEach((th) => th.onclick = () => { a.prof = String(a.prof) === th.dataset.pf ? '' : th.dataset.pf; vAgenda(); });
  $$('[data-pt]').forEach((b) => b.onclick = () => verTurno(rows.find((r) => r.id === Number(b.dataset.pt))));
  // El dia de hoy se actualiza solo cada 20 s (si no hay una ventana abierta) para ver quien llego, quien se esta atendiendo y quien terminó
  clearInterval(S.refresh);
  if (esHoy) S.refresh = setInterval(async () => {
    if (S.view !== 'agenda' || S.ag.modo !== 'dia' || document.querySelector('.ov') || document.hidden) return;
    const sc = $('.agenda')?.scrollTop; await vAgenda(); const n = $('.agenda'); if (n && sc) n.scrollTop = sc;
  }, 20000);
}
function etiquetaEstado(e) {
  if (e === 'atendiendo') return '<span class="live"><i></i>EN ATENCIÓN</span>';
  if (e === 'en_espera') return '<span class="badge b-en_espera">⏳ Esperando</span>';
  if (e === 'atendido') return '<span class="badge b-atendido">✔ Terminado</span>';
  if (e === 'ausente') return '<span class="badge b-ausente">✖ No vino</span>';
  return `<span class="badge b-${e}">${ESTADOS[e]}</span>`;
}
// Resumen del dia: cuantos hay en cada situacion y quien esta en atencion / sala de espera
function panelSala(rows, esHoy) {
  if (!rows.length) return '';
  const c = (e) => rows.filter((r) => r.estado === e).length;
  const lista = (e) => rows.filter((r) => r.estado === e).map((r) => `<button class="chip-p" data-pt="${r.id}">${esc(r.paciente)} <small>${esc(r.hora)}${S.ag.prof ? '' : ' · ' + esc(r.profesional)}</small></button>`).join('');
  const por = c('pendiente') + c('confirmado');
  return `<div class="card sala noprint"><div class="sala-top">
    <span class="sc sc-por"><b>${por}</b> por venir</span><span class="sc sc-esp"><b>${c('en_espera')}</b> en espera</span><span class="sc sc-at"><b>${c('atendiendo')}</b> en atención</span><span class="sc sc-ter"><b>${c('atendido')}</b> terminados</span><span class="sc sc-aus"><b>${c('ausente')}</b> no vinieron</span>${esHoy ? '<span class="grow"></span><span class="small mut">● se actualiza solo</span>' : ''}</div>
    ${c('atendiendo') ? `<div class="sala-l"><span class="sl at">En atención ahora</span>${lista('atendiendo')}</div>` : ''}
    ${c('en_espera') ? `<div class="sala-l"><span class="sl esp">Sala de espera</span>${lista('en_espera')}</div>` : ''}</div>`;
}
async function agMes() {
  const a = S.ag; const d = parse(a.fecha); const y = d.getFullYear(), m = d.getMonth();
  $('#tit').textContent = `${MESES[m]} ${y}`;
  const first = new Date(y, m, 1), last = new Date(y, m + 1, 0);
  const res = await api(`/agenda/resumen?from=${iso(first)}&to=${iso(last)}${a.prof ? `&professional_id=${a.prof}` : ''}`);
  const cnt = Object.fromEntries(res.map((r) => [r.fecha, r.n]));
  let h = ['L', 'M', 'M', 'J', 'V', 'S'].map((x) => `<div class="dn">${x}</div>`).join('');
  for (let i = 0; i < (first.getDay() === 0 ? 0 : first.getDay() - 1); i++) h += '<div></div>';
  for (let day = 1; day <= last.getDate(); day++) { if (new Date(y, m, day).getDay() === 0) continue; const f = iso(new Date(y, m, day)); h += `<button data-d="${f}" class="${f === hoy() ? 'hoy' : ''}"><b>${day}</b>${cnt[f] ? `<span class="n">${cnt[f]}</span>` : ''}</button>`; }
  $('#ag').innerHTML = `<div class="cal s6">${h}</div>`;
  $$('[data-d]').forEach((b) => b.onclick = () => { a.fecha = b.dataset.d; a.modo = 'dia'; vAgenda(); });
}
async function agAnio() {
  const a = S.ag; const y = parse(a.fecha).getFullYear(); $('#tit').textContent = `Año ${y}`;
  const res = await api(`/agenda/resumen?from=${y}-01-01&to=${y}-12-31${a.prof ? `&professional_id=${a.prof}` : ''}`);
  const cnt = Object.fromEntries(res.map((r) => [r.fecha, r.n]));
  const lvl = (n) => (!n ? '' : n < 8 ? 'l1' : n < 16 ? 'l2' : n < 24 ? 'l3' : 'l4');
  $('#ag').innerHTML = `<div class="year">${MESES.map((mn, m) => {
    const first = new Date(y, m, 1), last = new Date(y, m + 1, 0); let h = ['L', 'M', 'M', 'J', 'V', 'S'].map((x) => `<b>${x}</b>`).join('');
    for (let i = 0; i < (first.getDay() === 0 ? 0 : first.getDay() - 1); i++) h += '<span class="e">.</span>';
    for (let d = 1; d <= last.getDate(); d++) { if (new Date(y, m, d).getDay() === 0) continue; const f = iso(new Date(y, m, d)); h += `<button data-d="${f}" class="${lvl(cnt[f])}" title="${cnt[f] || 0} turnos">${d}</button>`; }
    return `<div class="card"><h3 style="text-transform:capitalize">${mn}</h3><div class="mini s6">${h}</div></div>`; }).join('')}</div><p class="small mut">Cuanto más oscuro el día, más turnos. Tocá un día para abrirlo.</p>`;
  $$('[data-d]').forEach((b) => b.onclick = () => { a.fecha = b.dataset.d; a.modo = 'dia'; vAgenda(); });
}
function nuevoTurno(pre = {}) {
  const m = modal(`<h2>Nuevo turno</h2><form><div class="grid">
    <div class="full" id="pp"></div>
    <div><label>Profesional</label><select name="professional_id" required>${profOpts(pre.professional_id, 'Elegir…')}</select></div>
    <div><label>Fecha</label><input type="date" name="fecha" value="${pre.fecha || hoy()}" required></div>
    <div><label>Hora</label><select name="hora" required></select></div>
    <div><label>Tipo de turno</label><select name="tipo">${opts(Object.entries(TIPOS), 'estudio_pisada')}</select></div>
    <div class="full"><label>Observaciones</label><input name="observaciones" maxlength="500"></div>
    <label class="chk"><input type="checkbox" name="primera_vez"> Primera vez</label>
    <label class="chk"><input type="checkbox" name="confirmar" checked> Confirmar y avisar al paciente</label>
    <label class="chk"><input type="checkbox" name="sobreturno"> Sobreturno (fuera de grilla)</label></div>
    <div class="row end" style="margin-top:14px"><button type="button" class="btn sec" data-close>Cancelar</button><button class="btn">Guardar turno</button></div></form>`);
  patientPicker($('#pp', m.el), null, pre.paciente);
  const f = $('form', m.el);
  const cargaHoras = guard(async () => {
    const p = f.professional_id.value, d = f.fecha.value; const sel = f.hora; if (!p || !d) { sel.innerHTML = ''; return; }
    const libres = await api(`/agenda/libres?professional_id=${p}&fecha=${d}`);
    sel.innerHTML = libres.length ? opts(libres.map((h) => [h, h]), pre.hora) : '<option value="">Sin horarios libres</option>';
    if (pre.hora && !libres.includes(pre.hora)) sel.insertAdjacentHTML('afterbegin', `<option value="${esc(pre.hora)}" selected>${esc(pre.hora)}</option>`);
  });
  f.professional_id.onchange = f.fecha.onchange = () => { pre.hora = null; cargaHoras(); }; cargaHoras();
  f.addEventListener('submit', guard(async (e) => {
    e.preventDefault(); const d = formData(f); if (!d.patient_id) { toast('Elegí un paciente de la lista', true); return; }
    await api('/appointments', 'POST', d); m.close(); toast('Turno guardado'); if (S.view === 'agenda') vAgenda();
  }));
}
// Flujo de atencion: iniciar (pasa a "atendiendo" y abre la ficha) -> terminar (cierra la ficha y el turno queda "terminado")
function botonesAtencion(t) {
  const llego = ['pendiente', 'confirmado'].includes(t.estado) ? '<button class="btn sec" data-e="en_espera">📍 Llegó (sala de espera)</button>' : '';
  return llego + botonesAtencion0(t);
}
function botonesAtencion0(t) {
  const cerrado = ['atendido', 'ausente', 'cancelado'].includes(t.estado);
  if (t.tipo === 'estudio_pisada') {
    if (t.ficha_id) return `<button class="btn ver" data-ficha="${t.ficha_id}">${t.estado === 'atendido' ? 'Ver ficha' : '▶ Continuar ficha'}</button>`;
    return cerrado ? '' : '<button class="btn ver" data-iniciar="1">▶ Iniciar atención (abrir ficha)</button>';
  }
  if (t.estado === 'atendiendo') return '<button class="btn ver" data-e="atendido">✔ Terminar atención</button>';
  return cerrado ? '' : '<button class="btn ver" data-e="atendiendo">▶ Iniciar atención</button>';
}
function verTurno(t) {
  const num = telLimpio(t.celular || t.telefono);
  const m = modal(`<h2>${esc(t.paciente)}</h2><p>${fmtFecha(t.fecha)} · <b>${esc(t.hora)}</b> · ${esc(t.profesional)} · ${esc(TIPOS[t.tipo])} <span class="badge b-${t.estado}">${ESTADOS[t.estado]}</span></p>
    ${t.observaciones ? `<p class="alert">${esc(t.observaciones)}</p>` : ''}<p class="small mut">Tel: ${esc(t.celular || t.telefono || '—')} · Obra social: ${esc(t.obra_social || '—')}</p>
    <div class="row">${botonesAtencion(t)}${['confirmado', 'ausente'].filter((e) => e !== t.estado && !['atendiendo', 'atendido'].includes(t.estado)).map((e) => `<button class="btn sec sm" data-e="${e}">${ESTADOS[e]}</button>`).join('')}<button class="btn neg sm" data-e="cancelado">Cancelar turno</button></div>
    <h3 style="margin-top:16px">Reprogramar</h3><div class="row"><input type="date" id="rf" value="${t.fecha}" style="width:auto"><select id="rh" style="width:auto"></select><button class="btn sm" id="rg">Mover</button></div>
    <div class="row end" style="margin-top:16px"><button class="btn ver" id="ficha">Abrir ficha del paciente</button><button class="btn sec" data-close>Cerrar</button></div>`);
  const sel = m.$('#rh');
  const horas = guard(async () => { const l = await api(`/agenda/libres?professional_id=${t.professional_id}&fecha=${m.$('#rf').value}`); sel.innerHTML = opts(l.map((h) => [h, h]), t.hora, l.length ? null : 'Sin horarios'); });
  m.$('#rf').onchange = horas; horas();
  m.$$('[data-e]').forEach((b) => b.onclick = guard(async () => { if (b.dataset.e === 'cancelado' && !confirm('¿Cancelar este turno?')) return; await api(`/appointments/${t.id}`, 'PUT', { estado: b.dataset.e }); m.close(); toast('Turno actualizado'); vAgenda(); }));
  m.$$('[data-ficha]').forEach((b) => b.onclick = () => { m.close(); abrirFicha(b.dataset.ficha); });
  m.$$('[data-iniciar]').forEach((b) => b.onclick = guard(async () => { const r = await api('/fichas', 'POST', { appointment_id: t.id }); m.close(); abrirFicha(r.id); }));
  m.$('#rg').onclick = guard(async () => { if (!sel.value) return; await api(`/appointments/${t.id}`, 'PUT', { fecha: m.$('#rf').value, hora: sel.value }); m.close(); toast('Turno reprogramado'); vAgenda(); });
  m.$('#ficha').onclick = () => { m.close(); go('pacientes', t.patient_id); };
}

// ============ PACIENTES ============
async function vPacientes(abrirId) {
  if (abrirId) return ficha(abrirId);
  main().innerHTML = `<div class="card"><div class="row"><input id="q" placeholder="Buscar por apellido, nombre, DNI o teléfono…" class="grow" autofocus><button class="btn ver" id="np">+ Nuevo paciente</button></div></div><div class="card" id="lista"></div>`;
  let timer; const buscar = guard(async () => {
    const rows = await api(`/patients?q=${encodeURIComponent($('#q').value.trim())}`);
    $('#lista').innerHTML = `<table><thead><tr><th>Paciente</th><th>DNI</th><th>Contacto</th><th>Última visita</th><th>Próximo turno</th></tr></thead><tbody>${rows.map((p) => `<tr class="clk" data-id="${p.id}"><td><b>${esc(p.apellido)} ${esc(p.nombre)}</b>${p.diabetico ? ' <span class="badge b-error">Diabético</span>' : ''}</td><td>${esc(p.dni || '')}</td><td>${esc(p.celular || p.telefono || '')}</td><td>${fmtFecha(p.ultima_visita)}</td><td>${p.proximo_turno ? fmtFecha(p.proximo_turno.slice(0, 10)) + ' ' + p.proximo_turno.slice(11) : '—'}</td></tr>`).join('') || '<tr><td colspan="5" class="mut">Sin resultados</td></tr>'}</tbody></table><p class="small mut">${rows.length === 100 ? 'Se muestran los primeros 100. Afiná la búsqueda.' : `${rows.length} paciente(s)`}</p>`;
    $$('tr[data-id]').forEach((r) => r.onclick = () => ficha(r.dataset.id));
  });
  $('#q').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(buscar, 250); }); $('#np').onclick = () => formPaciente(); buscar();
}
const patForm = (p = {}) => `<div class="grid">
  <div><label>Apellido *</label><input name="apellido" value="${esc(p.apellido)}" required></div><div><label>Nombre *</label><input name="nombre" value="${esc(p.nombre)}"></div>
  <div><label>DNI</label><input name="dni" value="${esc(p.dni)}" inputmode="numeric"></div><div><label>Sexo</label><select name="sexo">${opts([['M', 'Masculino'], ['F', 'Femenino']], p.sexo, '—')}</select></div>
  <div><label>Fecha de nacimiento</label><input type="date" name="fecha_nac" value="${esc(p.fecha_nac)}"></div><div><label>Fecha de alta</label><input value="${esc(fmtFecha(p.fecha_alta))}" disabled></div>
  <div class="full"><label>Dirección</label><input name="direccion" value="${esc(p.direccion)}"></div>
  <div><label>Localidad</label><input name="localidad" value="${esc(p.localidad)}"></div><div><label>Provincia</label><input name="provincia" value="${esc(p.provincia)}"></div><div><label>C.P.</label><input name="cp" value="${esc(p.cp)}"></div>
  <div><label>Celular (WhatsApp) — con característica, sin 0 ni 15</label><input name="celular" value="${esc(p.celular)}" placeholder="2954 454333"></div><div><label>Teléfono fijo</label><input name="telefono" value="${esc(p.telefono)}"></div>
  <div><label>Email</label><input type="email" name="email" value="${esc(p.email)}"></div>
  <div><label>Obra social</label><input name="obra_social" value="${esc(p.obra_social)}"></div><div><label>N° afiliado</label><input name="nro_afiliado" value="${esc(p.nro_afiliado)}"></div>
  <div><label>Profesión / trabajo</label><input name="profesion" value="${esc(p.profesion)}"></div>
  <label class="chk"><input type="checkbox" name="diabetico" ${p.diabetico ? 'checked' : ''}> Es diabético</label>
  <label class="chk"><input type="checkbox" name="actividad_fisica" ${p.actividad_fisica ? 'checked' : ''}> Realiza actividad física</label>
  <div><label>¿Qué actividad? (tipo / frecuencia)</label><input name="actividad_tipo" value="${esc(p.actividad_tipo)}" placeholder="Running, fútbol, caminata…"></div>
  <div><label>Usa plantillas</label><select name="usa_plantillas">${opts([['Usa', 'Usa'], ['No usa', 'No usa'], ['A veces', 'A veces']], p.usa_plantillas, '—')}</select></div>
  <div><label>Avisos por</label><select name="notificar">${opts([['ambos', 'Email y WhatsApp'], ['whatsapp', 'Solo WhatsApp'], ['email', 'Solo email'], ['ninguno', 'No avisar']], p.notificar || 'ambos')}</select></div>
  <div><label>Próxima visita sugerida</label><input type="date" name="proxima_visita" value="${esc(p.proxima_visita)}"></div>
  <div class="full"><label>Observaciones</label><textarea name="observaciones">${esc(p.observaciones)}</textarea></div></div>`;
function formPaciente(p) {
  const m = modal(`<h2>${p ? 'Editar paciente' : 'Nuevo paciente'}</h2><form>${patForm(p)}<div class="row end" style="margin-top:14px"><button type="button" class="btn sec" data-close>Cancelar</button><button class="btn">Guardar</button></div></form>`, { large: true });
  $('form', m.el).addEventListener('submit', guard(async (e) => {
    e.preventDefault(); const d = formData(e.target);
    try { const r = p ? await api(`/patients/${p.id}`, 'PUT', d) : await api('/patients', 'POST', d); m.close(); toast('Paciente guardado'); ficha(p ? p.id : r.id); }
    catch (err) { if (err.status === 409 && confirm(`${err.message}. ¿Crear igualmente?`)) { const r = await api('/patients', 'POST', { ...d, forzar: 1 }); m.close(); ficha(r.id); } else throw err; }
  }));
}
async function ficha(id, tab = 'historia') {
  const d = await api(`/patients/${id}`); const p = d.paciente; S.view = 'pacientes';
  const vence = d.plantillas[0] ? (() => { const x = parse(d.plantillas[0].fecha_entrega); x.setMonth(x.getMonth() + d.plantillas[0].renovar_meses); return iso(x); })() : null;
  const prox = d.turnos.filter((t) => t.fecha >= hoy() && ['pendiente', 'confirmado', 'en_espera', 'atendiendo'].includes(t.estado)).sort((a, b) => (a.fecha + a.hora).localeCompare(b.fecha + b.hora));
  const proxHtml = prox.length ? `<div class="card proxt"><h3 style="margin:0 0 8px">📅 Turnos próximos</h3>${prox.map((t) => `<div class="row" style="gap:14px;padding:4px 0"><b>${fmtFecha(t.fecha)} · ${esc(t.hora)} hs</b><span>${esc(t.profesional)}</span><span class="mut">${esc(TIPOS[t.tipo] || '')}</span>${etiquetaEstado(t.estado)}${t.origen === 'paciente' ? '<span class="badge">sacó turno por la web</span>' : ''}</div>`).join('')}</div>` : '';
  main().innerHTML = `<div class="row noprint" style="margin-bottom:10px"><button class="btn sec sm" id="back">← Pacientes</button></div>
  <div class="card"><div class="row"><div class="grow"><h2 style="margin:0">${esc(p.apellido)} ${esc(p.nombre)} ${p.diabetico ? '<span class="badge b-error">Diabético</span>' : ''}</h2>
    <div class="small mut">DNI ${esc(p.dni || '—')} · Nac. ${fmtFecha(p.fecha_nac)} · Alta ${fmtFecha(p.fecha_alta)} · ${esc(p.celular || p.telefono || 'sin teléfono')} · ${esc(p.email || 'sin email')} · ${esc(p.obra_social || 'sin obra social')}</div>
    <div class="small">Actividad física: <b>${p.actividad_fisica ? 'Sí' + (p.actividad_tipo ? ' – ' + esc(p.actividad_tipo) : '') : 'No'}</b></div></div>
    <button class="btn sec" id="ed">Editar datos</button><button class="btn ver" id="nt">+ Turno</button></div>
    <div class="row" style="margin-top:10px"><span class="badge">Última visita: ${fmtFecha(p.ultima_visita)}</span><span class="badge">Próximo turno: ${p.proximo_turno ? fmtFecha(p.proximo_turno.slice(0, 10)) + ' ' + p.proximo_turno.slice(11) : '—'}</span>${p.proxima_visita ? `<span class="badge">Próxima visita sugerida: ${fmtFecha(p.proxima_visita)}</span>` : ''}${vence ? `<span class="badge ${vence <= hoy() ? 'b-pendiente' : ''}">Renovar plantillas: ${fmtFecha(vence)}</span>` : ''}</div>
    ${p.observaciones ? `<p class="alert small">${esc(p.observaciones)}</p>` : ''}</div>
  ${proxHtml}
  <div class="tabs2">${[['historia', `Historia clínica (${d.historia.length})`], ['estudios', `Estudios (${d.estudios.length})`], ['plantillas', `Plantillas (${d.plantillas.length})`], ['turnos', `Turnos (${d.turnos.length})`]].map(([k, l]) => `<button data-t="${k}" class="${k === tab ? 'on' : ''}">${l}</button>`).join('')}</div><div id="tabc"></div>`;
  $('#back').onclick = () => go('pacientes'); $('#ed').onclick = () => formPaciente(p); $('#nt').onclick = () => nuevoTurno({ paciente: p });
  $$('[data-t]').forEach((b) => b.onclick = () => ficha(id, b.dataset.t));
  const c = $('#tabc');
  if (tab === 'historia') {
    c.innerHTML = `<div class="card"><div class="row"><h3 class="grow" style="margin:0">Historia clínica</h3><button class="btn ver" id="na">+ Registrar atención</button></div><div style="margin-top:14px">${d.historia.map((h) => `<div class="hist"><div class="d">${fmtFecha(h.fecha)} · ${esc(TIPOS[h.tipo] || h.tipo)}${h.titulo ? ' — ' + esc(h.titulo) : ''}</div><div class="small mut">${esc(h.profesional || '')}${h.derivante ? ' · Derivó: ' + esc(h.derivante) : ''}${h.proxima_visita ? ' · Próxima visita: ' + fmtFecha(h.proxima_visita) : ''}</div>${h.detalle ? `<pre>${esc(h.detalle)}</pre>` : ''}</div>`).join('') || '<p class="mut">Sin registros todavía.</p>'}</div></div>`;
    $('#na').onclick = () => formAtencion(p);
  } else if (tab === 'estudios') {
    c.innerHTML = `<div class="card"><div class="row"><h3 class="grow" style="margin:0">Estudios de la pisada</h3><button class="btn ver" id="nf">Nueva ficha de la pisada</button><button class="btn sec" id="ne">Cargar PDF / rápido</button></div><table><thead><tr><th>Fecha</th><th>Pisada</th><th>Pie</th><th>Derecho / Izquierdo</th><th>Observaciones</th><th></th></tr></thead><tbody>${d.estudios.map((e) => `<tr><td>${fmtFecha(e.fecha)}</td><td>${esc(e.tipo_pisada || '')}</td><td>${esc(e.tipo_pie || '')}</td><td class="small">${esc(e.pie_der || '')}<br>${esc(e.pie_izq || '')}</td><td class="small">${esc(e.observaciones || '')}</td><td>${e.tiene_pdf ? `<a class="btn sm sec" target="_blank" href="/api/estudios/${e.id}/pdf">PDF</a>` : ''}${e.origen === 'ficha' ? `<button class="btn sm ${e.estado === 'abierto' ? 'ver' : 'sec'}" data-f="${e.id}">${e.estado === 'abierto' ? 'Continuar ficha' : 'Ver ficha'}</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="6" class="mut">Sin estudios.</td></tr>'}</tbody></table></div>`;
    $('#ne').onclick = () => go('estudios', p); $('#nf').onclick = () => { S.fichaOrigen = 1; nuevaFicha(p); };
    $$('[data-f]').forEach((b) => b.onclick = () => { S.fichaOrigen = 1; abrirFicha(b.dataset.f); });
  } else if (tab === 'plantillas') {
    c.innerHTML = `<div class="card"><div class="row"><h3 class="grow" style="margin:0">Plantillas entregadas</h3><button class="btn ver" id="npl">+ Registrar entrega</button></div><table><thead><tr><th>Entrega</th><th>Renovar cada</th><th>Vence</th><th>Último aviso</th><th>Nota</th></tr></thead><tbody>${d.plantillas.map((x) => { const v = parse(x.fecha_entrega); v.setMonth(v.getMonth() + x.renovar_meses); return `<tr><td>${fmtFecha(x.fecha_entrega)}</td><td>${x.renovar_meses} meses</td><td>${fmtFecha(iso(v))}</td><td>${fmtFecha(x.ultimo_aviso)}</td><td>${esc(x.nota || '')}</td></tr>`; }).join('') || '<tr><td colspan="5" class="mut">Sin plantillas registradas.</td></tr>'}</tbody></table></div>`;
    $('#npl').onclick = () => { const m = modal(`<h2>Entrega de plantillas</h2><form><div class="grid"><div><label>Fecha de entrega</label><input type="date" name="fecha_entrega" value="${hoy()}" required></div><div><label>Renovar cada (meses)</label><input type="number" name="renovar_meses" value="12" min="1" max="60"></div><div class="full"><label>Nota</label><input name="nota"></div></div><div class="row end" style="margin-top:14px"><button type="button" class="btn sec" data-close>Cancelar</button><button class="btn">Guardar</button></div></form>`); $('form', m.el).addEventListener('submit', guard(async (e) => { e.preventDefault(); await api('/plantillas', 'POST', { ...formData(e.target), patient_id: p.id }); m.close(); ficha(id, 'plantillas'); })); };
  } else {
    c.innerHTML = `<div class="card"><table><thead><tr><th>Fecha</th><th>Hora</th><th>Profesional</th><th>Tipo</th><th>Estado</th></tr></thead><tbody>${d.turnos.map((t) => `<tr><td>${fmtFecha(t.fecha)}</td><td>${esc(t.hora)}</td><td>${esc(t.profesional)}</td><td>${esc(TIPOS[t.tipo] || '')}</td><td><span class="badge b-${t.estado}">${ESTADOS[t.estado]}</span></td></tr>`).join('') || '<tr><td colspan="5" class="mut">Sin turnos.</td></tr>'}</tbody></table></div>`;
  }
}
async function formAtencion(p, pre = {}) {
  const der = await api('/derivantes');
  const m = modal(`<h2>Registrar atención — ${esc(p.apellido)} ${esc(p.nombre)}</h2><form><div class="grid">
    <div><label>Fecha</label><input type="date" name="fecha" value="${pre.fecha || hoy()}" required></div>
    <div><label>Tipo</label><select name="tipo">${opts(Object.entries(TIPOS), pre.tipo || 'control')}</select></div>
    <div><label>Profesional</label><select name="professional_id">${profOpts(pre.professional_id || S.user.professional_id, '—')}</select></div>
    <div><label>Derivado por (médico/kinesiólogo)</label><select name="derivante_id">${opts(der.map((x) => [x.id, x.nombre]), '', '—')}</select></div>
    <div class="full"><label>Título / diagnóstico</label><input name="titulo" maxlength="120"></div>
    <div class="full"><label>Detalle de lo realizado</label><textarea name="detalle" rows="5"></textarea></div>
    <div><label>Próxima visita</label><input type="date" name="proxima_visita"></div>
    <div><label>Si es entrega de plantillas: renovar en (meses)</label><input type="number" name="renovar_meses" value="12" min="1" max="60"></div></div>
    <div class="row end" style="margin-top:14px"><button type="button" class="btn sec" data-close>Cancelar</button><button class="btn">Guardar</button></div></form>`, { large: true });
  $('form', m.el).addEventListener('submit', guard(async (e) => { e.preventDefault(); await api('/atenciones', 'POST', { ...formData(e.target), patient_id: p.id }); m.close(); toast('Atención registrada'); if (S.view === 'pacientes') ficha(p.id); else vPodologias(); }));
}

// ============ PODOLOGIAS ============
async function vPodologias() {
  const rows = await api('/podologias?limit=150');
  main().innerHTML = `<div class="card"><div class="row"><h2 class="grow" style="margin:0">Podologías realizadas</h2><button class="btn ver" id="np">+ Cargar podología</button></div>
  <table style="margin-top:10px"><thead><tr><th>Fecha</th><th>Paciente</th><th>Pedicuro/a</th><th>Tratamiento</th><th>Detalle</th><th>Próxima</th></tr></thead><tbody>${rows.map((r) => `<tr class="clk" data-p="${r.patient_id}"><td>${fmtFecha(r.fecha)}</td><td><b>${esc(r.paciente)}</b></td><td>${esc(r.profesional || '')}</td><td>${esc(r.titulo || '')}</td><td class="small">${esc((r.detalle || '').slice(0, 140))}</td><td>${fmtFecha(r.proxima_visita)}</td></tr>`).join('')}</tbody></table></div>`;
  $$('tr[data-p]').forEach((r) => r.onclick = () => go('pacientes', Number(r.dataset.p)));
  $('#np').onclick = () => {
    const m = modal(`<h2>Cargar podología</h2><form><div class="grid"><div class="full" id="pp"></div>
      <div><label>Fecha</label><input type="date" name="fecha" value="${hoy()}" required></div><div><label>Pedicuro/a</label><select name="professional_id" required>${profOpts(S.user.professional_id, 'Elegir…', 'pedicura')}</select></div>
      <div class="full"><label>Tratamiento realizado</label><input name="titulo" placeholder="Ej.: Onicocriptosis, helomas, quiropodia…"></div>
      <div class="full"><label>Detalle / observaciones</label><textarea name="detalle" rows="4"></textarea></div><div><label>Próxima visita</label><input type="date" name="proxima_visita"></div></div>
      <div class="row end" style="margin-top:14px"><button type="button" class="btn sec" data-close>Cancelar</button><button class="btn">Guardar</button></div></form>`);
    patientPicker($('#pp', m.el));
    $('form', m.el).addEventListener('submit', guard(async (e) => { e.preventDefault(); const d = formData(e.target); if (!d.patient_id) { toast('Elegí un paciente', true); return; } await api('/atenciones', 'POST', { ...d, tipo: 'pedicura' }); m.close(); toast('Podología cargada'); vPodologias(); }));
  };
}

// ============ ESTUDIOS (PDF + manual) ============
// une los dos lados en un texto: "Cavo 2º (ambos)" o "Cavo 2º (der.), Normal (izq.)"
function resumenLados(der, izq) {
  der = (der || '').trim(); izq = (izq || '').trim();
  if (der && izq) return der === izq ? `${der} (ambos)` : `${der} (der.), ${izq} (izq.)`;
  return der ? `${der} (der.)` : izq ? `${izq} (izq.)` : '';
}
const OP_PISADA = ['Pronador', 'Neutro', 'Supinador'];
const OP_TIPOPIE = ['Cavo', 'Normal', 'Plano'];
const OP_PIE = ['Cavo 1º', 'Cavo 2º', 'Cavo 3º', 'Normal', 'Plano 1º', 'Plano 2º', 'Plano 3º'];
// combo con las opciones fijas; si el PDF trajo algo distinto se conserva como opción para no perder el dato
function combo(name, lista, valor) {
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[º°]/g, '').replace(/\s+/g, ' ').trim();
  const v = String(valor || '').trim(); const nv = norm(v);
  let sel = lista.find((o) => norm(o) === nv) || (nv ? lista.find((o) => nv.startsWith(norm(o)) && norm(o).length > 3) : null);
  const extra = v && !sel ? `<option value="${esc(v)}" selected>${esc(v)} (leído del PDF)</option>` : '';
  return `<select name="${name}"><option value="">— elegir —</option>${lista.map((o) => `<option ${o === sel ? 'selected' : ''}>${esc(o)}</option>`).join('')}${extra}</select>`;
}
async function vEstudios(pre) {
  main().innerHTML = `<div class="card"><h2>Cargar estudio de la pisada</h2><p class="mut small">Subí el PDF del estudio: el sistema lee los datos y vos los revisás antes de guardar. Si el PDF es una imagen escaneada o no se lee bien, completá todo a mano.</p>
  <div class="row"><input type="file" id="pdf" accept="application/pdf" style="width:auto"><button class="btn" id="leer">Leer PDF</button><button class="btn ver" id="nficha">Completar ficha de la pisada</button><button class="btn sec" id="manual">Carga rápida (sin PDF)</button></div></div><div id="ef"></div><div id="cons"></div>`;
  consultaEstudios();
  const form = (datos = {}, token, nombre, pac) => {
    $('#ef').innerHTML = `<div class="card"><h3>Datos del estudio ${nombre ? `<span class="badge">${esc(nombre)}</span>` : ''}</h3>
    ${token ? `<div class="alert ${pac ? 'ok' : 'warn'} small">${pac ? `Paciente encontrado por DNI: <b>${esc(pac.apellido)} ${esc(pac.nombre)}</b>` : `No se encontró un paciente con ese DNI${datos.nombre ? ` (el PDF dice: “${esc(datos.nombre)}”)` : ''}. Elegilo manualmente.`}</div>` : ''}
    <form><div class="grid"><div class="full" id="pp"></div>
    <div><label>Fecha del estudio</label><input type="date" name="fecha" value="${esc(datos.fecha || hoy())}" required></div><div><label>Profesional</label><select name="professional_id">${profOpts(S.user.professional_id, '—', 'ortesista')}</select></div>
    <div><label>Pisada derecha</label>${combo('pisada_der', OP_PISADA, datos.tipo_pisada)}</div><div><label>Pisada izquierda</label>${combo('pisada_izq', OP_PISADA, datos.tipo_pisada)}</div>
    <div><label>Pie derecho</label>${combo('pie_der', OP_PIE, datos.pie_der)}</div><div><label>Pie izquierdo</label>${combo('pie_izq', OP_PIE, datos.pie_izq)}</div>
    <div><label>Peso (kg)</label><input name="peso" type="number" step="0.1" value="${esc(datos.peso)}"></div><div><label>Estatura (m)</label><input name="estatura" type="number" step="0.01" value="${esc(datos.estatura)}"></div><div><label>N° calzado</label><input name="nro_calzado" value="${esc(datos.nro_calzado)}"></div>
    <div class="full"><label>Observaciones</label><textarea name="observaciones" rows="4">${esc(datos.observaciones)}</textarea></div></div>
    <div class="row end" style="margin-top:14px"><button class="btn">Guardar estudio</button></div></form></div>`;
    patientPicker($('#pp'), null, pac || (pre && pre.id ? pre : null));
    $('#ef form').addEventListener('submit', guard(async (e) => {
      e.preventDefault(); const d = formData(e.target); if (!d.patient_id) { toast('Elegí el paciente', true); return; }
      d.tipo_pie = resumenLados(d.pie_der, d.pie_izq); d.tipo_pisada = resumenLados(d.pisada_der, d.pisada_izq); delete d.pisada_der; delete d.pisada_izq;
      const fd = new FormData(); for (const [k, v] of Object.entries(d)) fd.append(k, v); if (token) { fd.append('token', token); fd.append('nombre_archivo', nombre || ''); }
      await api('/estudios', 'POST', fd, true); toast('Estudio guardado'); $('#ef').innerHTML = ''; $('#pdf').value = '';
    }));
  };
  $('#manual').onclick = () => form();
  $('#nficha').onclick = () => nuevaFicha(pre && pre.id ? pre : null);
  $('#leer').onclick = guard(async () => {
    const f = $('#pdf').files[0]; if (!f) { toast('Elegí un archivo PDF', true); return; }
    const fd = new FormData(); fd.append('pdf', f); $('#leer').disabled = true;
    try { const r = await api('/estudios/extraer', 'POST', fd, true); if (r.texto_vacio) toast('El PDF no tiene texto legible: completá los datos a mano', true); form(r.datos, r.token, r.nombre_archivo, r.paciente); }
    finally { $('#leer').disabled = false; }
  });
  if (pre) form();
}

// ---- Consulta de estudios: filtros + tabla ----
async function consultaEstudios() {
  const f = S.fe || (S.fe = { desde: '', hasta: '', q: '', professional_id: '', pisada: '', pie: '', origen: '', estado: '' });
  const box = $('#cons'); if (!box) return;
  const sel = (n, lista, ph) => `<select data-f="${n}"><option value="">${ph}</option>${lista.map(([v, l]) => `<option value="${esc(v)}" ${String(f[n]) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  box.innerHTML = `<div class="card"><h2>Consulta de estudios</h2>
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr))">
    <div><label>Desde</label><input type="date" data-f="desde" value="${f.desde}"></div><div><label>Hasta</label><input type="date" data-f="hasta" value="${f.hasta}"></div>
    <div><label>Paciente / DNI</label><input data-f="q" value="${esc(f.q)}" placeholder="Apellido, nombre o DNI"></div>
    <div><label>Profesional</label>${sel('professional_id', S.profs.map((p) => [p.id, p.nombre]), 'Todos')}</div>
    <div><label>Pisada</label>${sel('pisada', OP_PISADA.map((o) => [o, o]), 'Todas')}</div>
    <div><label>Tipo de pie</label>${sel('pie', OP_TIPOPIE.map((o) => [o, o]), 'Todos')}</div>
    <div><label>Origen</label>${sel('origen', [['ficha', 'Ficha digital'], ['pdf', 'PDF'], ['manual', 'Carga manual'], ['legacy', 'Sistema anterior']], 'Todos')}</div>
    <div><label>Estado</label>${sel('estado', [['abierto', 'Ficha abierta'], ['terminado', 'Terminado']], 'Todos')}</div></div>
    <div class="row" style="margin-top:10px"><button class="btn" id="cbuscar">Buscar</button><button class="btn sec" id="climpiar">Limpiar</button><span class="small mut" id="ccant"></span></div>
    <div id="cres" style="margin-top:10px"></div></div>`;
  const leer = () => $$('[data-f]', box).forEach((e) => f[e.dataset.f] = e.value);
  const buscar = guard(async () => {
    leer(); const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
    const r = await api('/estudios' + (qs ? '?' + qs : ''));
    $('#ccant').textContent = `${r.rows.length}${r.mas ? '+' : ''} estudio(s)${r.mas ? ' (se muestran los 500 más recientes: afiná los filtros)' : ''}`;
    const lados = (e) => (e.pie_der || e.pie_izq) && !/\(/.test(e.tipo_pie || '') ? `Der: ${esc(e.pie_der || '—')} · Izq: ${esc(e.pie_izq || '—')}` : esc(e.tipo_pie || '');
    $('#cres').innerHTML = r.rows.length ? `<div style="overflow:auto"><table><thead><tr><th>Fecha</th><th>Paciente</th><th>DNI</th><th>Profesional</th><th>Pisada</th><th>Pie</th><th>Origen</th><th></th></tr></thead><tbody>${r.rows.map((e) => `<tr>
      <td>${fmtFecha(e.fecha)}</td><td><a href="#" data-p="${e.patient_id}"><b>${esc(e.paciente)}</b></a></td><td>${esc(e.dni || '')}</td><td>${esc(e.profesional || '')}</td>
      <td>${esc(e.tipo_pisada || '')}</td><td class="small">${lados(e)}</td>
      <td>${{ ficha: 'Ficha digital', pdf: 'PDF', manual: 'Manual', legacy: 'Anterior' }[e.origen] || ''}${e.estado === 'abierto' ? ' <span class="badge b-atendiendo">abierta</span>' : ''}</td>
      <td class="nowrap">${e.origen === 'ficha' ? `<button class="btn sm sec" data-fi="${e.id}">${e.estado === 'abierto' ? 'Continuar' : 'Ver'} ficha</button>` : ''}${e.tiene_pdf ? ` <a class="btn sm sec" target="_blank" href="/api/estudios/${e.id}/pdf">Ver PDF</a>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<p class="mut">No hay estudios con esos filtros.</p>';
    $$('[data-p]', box).forEach((a) => a.onclick = (ev) => { ev.preventDefault(); go('pacientes', Number(a.dataset.p)); });
    $$('[data-fi]', box).forEach((b) => b.onclick = () => abrirFicha(Number(b.dataset.fi)));
  });
  $('#cbuscar').onclick = buscar; $('#climpiar').onclick = () => { Object.keys(f).forEach((k) => f[k] = ''); consultaEstudios(); };
  $$('[data-f]', box).forEach((e) => { e.onchange = buscar; if (e.tagName === 'INPUT' && e.type === 'text' || e.dataset.f === 'q') e.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') buscar(); }); });
  buscar();
}

// ============ PROFESIONALES ============
async function vProfesionales() {
  const [profs, der] = await Promise.all([api('/professionals/all'), api('/derivantes')]);
  main().innerHTML = `<div class="card"><div class="row"><h2 class="grow" style="margin:0">Profesionales</h2><button class="btn ver" id="np">+ Nuevo profesional</button></div>
  <table style="margin-top:10px"><thead><tr><th>Nombre</th><th>Tipo</th><th>Días</th><th>Horarios</th><th>Intervalo</th><th>Web</th><th></th></tr></thead><tbody>${profs.map((p) => `<tr class="clk" data-id="${p.id}" style="${p.activo ? '' : 'opacity:.5'}"><td><div class="row" style="flex-wrap:nowrap">${avatar(p, 'sm')}<b>${esc(p.nombre)}</b></div></td><td>${esc(p.tipo)}</td><td>${p.dias.split(',').filter(Boolean).map((d) => DIAS[d].slice(0, 3)).join(' ')}</td><td>${JSON.parse(p.franjas).map((f) => f.join('–')).join(' / ')}</td><td>${p.intervalo} min</td><td>${p.reservable ? 'Sí' : 'No'}</td><td>${p.activo ? '' : 'Inactivo'}</td></tr>`).join('')}</tbody></table></div>
  <div class="card"><div class="row"><h3 class="grow" style="margin:0">Médicos y kinesiólogos que derivan (${der.length})</h3><button class="btn sec sm" id="nd">+ Agregar</button></div><p class="small mut" style="margin-bottom:0">${der.map((d) => esc(d.nombre)).join(' · ')}</p></div>`;
  const edit = (p = { nombre: '', tipo: 'ortesista', intervalo: 30, dias: '1,2,3,4,5', franjas: '[["08:30","12:00"],["16:00","20:00"]]', reservable: 1, activo: 1 }) => {
    const fr = JSON.parse(p.franjas); const dias = p.dias.split(',');
    const m = modal(`<h2>${p.id ? 'Editar' : 'Nuevo'} profesional</h2><form><div class="grid">
      <div class="full foto-box">${avatar(p, 'lg')}<div class="grow"><label>Foto</label><input type="file" id="fto" accept="image/jpeg,image/png,image/webp"><div class="small mut">JPG, PNG o WEBP, hasta 3 MB. Sin foto se muestra un muñeco.</div>${p.foto ? '<button type="button" class="btn sec sm" id="qf" style="margin-top:6px">Quitar foto</button>' : ''}</div></div>
      <div class="full"><label>Nombre *</label><input name="nombre" value="${esc(p.nombre)}" required></div>
      <div><label>Tipo</label><select name="tipo">${opts([['ortesista', 'Ortesista / ortopedista'], ['pedicura', 'Pedicuro/a'], ['kinesiologo', 'Kinesiólogo/a'], ['otro', 'Otro']], p.tipo)}</select></div>
      <div><label>Matrícula</label><input name="matricula" value="${esc(p.matricula)}"></div><div><label>Email</label><input name="email" type="email" value="${esc(p.email)}"></div><div><label>Teléfono</label><input name="telefono" value="${esc(p.telefono)}"></div>
      <div><label>Duración del turno (min)</label><input type="number" name="intervalo" min="5" max="120" value="${p.intervalo}"></div>
      <div class="full"><label>Días de atención</label><div class="row">${DIAS.map((n, i) => `<label class="chk"><input type="checkbox" data-d="${i}" ${dias.includes(String(i)) ? 'checked' : ''}> ${n.slice(0, 3)}</label>`).join('')}</div></div>
      <div><label>Mañana desde</label><input type="time" id="f0" value="${fr[0]?.[0] || ''}"></div><div><label>Mañana hasta</label><input type="time" id="f1" value="${fr[0]?.[1] || ''}"></div>
      <div><label>Tarde desde</label><input type="time" id="f2" value="${fr[1]?.[0] || ''}"></div><div><label>Tarde hasta</label><input type="time" id="f3" value="${fr[1]?.[1] || ''}"></div>
      <label class="chk"><input type="checkbox" name="reservable" ${p.reservable ? 'checked' : ''}> Los pacientes pueden sacar turno por la web</label>
      <label class="chk"><input type="checkbox" name="activo" ${p.activo ? 'checked' : ''}> Activo</label></div>
      <div class="row end" style="margin-top:14px"><button type="button" class="btn sec" data-close>Cancelar</button><button class="btn">Guardar</button></div></form>`);
    $('#fto', m.el).onchange = (e) => { const f = e.target.files[0]; if (f) $('.foto-box img', m.el).src = URL.createObjectURL(f); };
    const qf = $('#qf', m.el); if (qf) qf.onclick = guard(async () => { if (!confirm('¿Quitar la foto?')) return; await api(`/professionals/${p.id}/foto`, 'DELETE'); S.profs = await api('/professionals'); m.close(); vProfesionales(); });
    $('form', m.el).addEventListener('submit', guard(async (e) => {
      e.preventDefault(); const d = formData(e.target); const v = (i) => $(`#f${i}`, m.el).value;
      d.dias = $$('[data-d]', m.el).filter((c) => c.checked).map((c) => c.dataset.d).join(','); d.franjas = [[v(0), v(1)], [v(2), v(3)]].filter((f) => f[0] && f[1]);
      const rid = p.id ? (await api(`/professionals/${p.id}`, 'PUT', d), p.id) : (await api('/professionals', 'POST', d)).id;
      const fi = $('#fto', m.el).files[0];
      if (fi) { const fd = new FormData(); fd.append('foto', fi); await api(`/professionals/${rid}/foto`, 'POST', fd, true); }
      S.profs = await api('/professionals'); m.close(); toast('Guardado'); vProfesionales();
    }));
  };
  $('#np').onclick = () => edit(); $$('tr[data-id]').forEach((r) => r.onclick = () => edit(profs.find((p) => p.id === Number(r.dataset.id))));
  $('#nd').onclick = () => { const m = modal(`<h2>Agregar médico / kinesiólogo</h2><form><div class="grid"><div class="full"><label>Nombre *</label><input name="nombre" required></div><div><label>Tipo</label><select name="tipo"><option value="medico">Médico</option><option value="kinesiologo">Kinesiólogo</option></select></div><div><label>Especialidad</label><input name="especialidad"></div></div><div class="row end" style="margin-top:14px"><button type="button" class="btn sec" data-close>Cancelar</button><button class="btn">Guardar</button></div></form>`); $('form', m.el).addEventListener('submit', guard(async (e) => { e.preventDefault(); await api('/derivantes', 'POST', formData(e.target)); m.close(); vProfesionales(); })); };
}

// ============ RECORDATORIOS ============
async function vRecordatorios() {
  const [due, log] = await Promise.all([api('/recordatorios'), api('/notificaciones')]);
  main().innerHTML = `<div class="card"><div class="row"><div class="grow"><h2 style="margin:0">Renovación de plantillas</h2><p class="small mut" style="margin:4px 0 0">Pacientes cuyas plantillas vencen pronto (o ya vencieron) y que no tienen turno futuro. Se avisa por email y/o WhatsApp según la preferencia de cada paciente.</p></div><button class="btn ver" id="all" ${due.length ? '' : 'disabled'}>Enviar a todos (${due.length})</button></div>
  <table style="margin-top:10px"><thead><tr><th>Paciente</th><th>Entrega</th><th>Vence</th><th>Último aviso</th><th>Contacto</th><th></th></tr></thead><tbody>${due.map((r) => `<tr><td><b>${esc(r.apellido)} ${esc(r.nombre)}</b></td><td>${fmtFecha(r.fecha_entrega)}</td><td>${fmtFecha(r.vence)}</td><td>${fmtFecha(r.ultimo_aviso)}</td><td class="small">${esc(r.celular || r.telefono || '')}<br>${esc(r.email || '')}</td><td><button class="btn sm" data-s="${r.plantilla_id}">Avisar</button></td></tr>`).join('') || '<tr><td colspan="6" class="mut">No hay renovaciones pendientes.</td></tr>'}</tbody></table></div>
  <div class="card"><h3>Historial de avisos</h3><p class="small mut">“Manual” = no hay envío automático configurado (ver Configuración): usá el botón para abrir WhatsApp o el correo con el mensaje listo.</p>
  <table><thead><tr><th>Fecha</th><th>Paciente</th><th>Canal</th><th>Estado</th><th>Mensaje</th><th></th></tr></thead><tbody>${log.map((n) => `<tr><td class="small">${esc(n.created_at)}</td><td>${esc(n.paciente || '')}</td><td>${esc(n.canal)}</td><td><span class="badge b-${n.estado}">${esc(n.estado)}</span>${n.error ? `<div class="small mut">${esc(n.error)}</div>` : ''}</td><td class="small">${esc(n.mensaje.slice(0, 110))}…</td><td>${n.estado !== 'enviado' && n.canal === 'whatsapp' && n.destino ? `<a class="btn sm ver" target="_blank" rel="noopener" href="${waLink(n.destino, n.mensaje)}">WhatsApp</a>` : n.estado !== 'enviado' && n.canal === 'email' ? `<a class="btn sm sec" href="mailto:${esc(n.destino)}?subject=${encodeURIComponent(n.asunto)}&body=${encodeURIComponent(n.mensaje)}">Email</a>` : ''}</td></tr>`).join('') || '<tr><td colspan="6" class="mut">Sin avisos.</td></tr>'}</tbody></table></div>`;
  $$('[data-s]').forEach((b) => b.onclick = guard(async () => { b.disabled = true; const r = await api('/recordatorios/enviar', 'POST', { plantilla_id: Number(b.dataset.s) }); toast(r.resultados.length ? 'Aviso procesado (ver historial)' : 'El paciente no tiene datos de contacto', !r.resultados.length); vRecordatorios(); }));
  $('#all').onclick = guard(async () => { if (!confirm(`¿Enviar aviso a ${due.length} paciente(s)?`)) return; const r = await api('/recordatorios/enviar-todos', 'POST'); toast(`${r.enviados} aviso(s) procesados`); vRecordatorios(); });
}

// ============ USUARIOS ============
async function vUsuarios() {
  const us = await api('/users');
  main().innerHTML = `<div class="card"><div class="row"><h2 class="grow" style="margin:0">Usuarios del sistema</h2><button class="btn ver" id="nu">+ Nuevo usuario</button></div><p class="small mut">Los pacientes se registran solos desde la web; acá se administran operadores, profesionales y administradores.</p>
  <table><thead><tr><th>Usuario</th><th>Nombre</th><th>Rol</th><th>Profesional</th><th>Estado</th></tr></thead><tbody>${us.filter((u) => u.role !== 'paciente').map((u) => `<tr class="clk" data-id="${u.id}"><td><b>${esc(u.username)}</b></td><td>${esc(u.nombre)}</td><td>${esc(u.role)}</td><td>${esc(S.profs.find((p) => p.id === u.professional_id)?.nombre || '')}</td><td>${u.activo ? 'Activo' : '<span class="badge b-error">Inactivo</span>'}</td></tr>`).join('')}</tbody></table>
  <p class="small mut">${us.filter((u) => u.role === 'paciente').length} paciente(s) registrado(s) en el portal.</p></div>`;
  const edit = (u) => {
    const m = modal(`<h2>${u ? 'Editar usuario' : 'Nuevo usuario'}</h2><form><div class="grid">
      <div><label>Usuario *</label><input name="username" value="${esc(u?.username)}" ${u ? 'disabled' : 'required'} autocomplete="off"></div><div><label>Nombre *</label><input name="nombre" value="${esc(u?.nombre)}" required></div>
      <div><label>Rol</label><select name="role">${opts([['operador', 'Operador (turnos y pacientes)'], ['profesional', 'Profesional'], ['admin', 'Administrador']], u?.role || 'operador')}</select></div>
      <div><label>Vincular a profesional</label><select name="professional_id">${profOpts(u?.professional_id, '—')}</select></div>
      <div><label>${u ? 'Nueva contraseña (vacío = no cambiar)' : 'Contraseña * (mín. 8)'}</label><input name="password" type="password" minlength="8" autocomplete="new-password" ${u ? '' : 'required'}></div>
      ${u ? `<label class="chk"><input type="checkbox" name="activo" ${u.activo ? 'checked' : ''}> Usuario activo</label>` : ''}</div>
      <div class="row end" style="margin-top:14px"><button type="button" class="btn sec" data-close>Cancelar</button><button class="btn">Guardar</button></div></form>`);
    $('form', m.el).addEventListener('submit', guard(async (e) => { e.preventDefault(); const d = formData(e.target); if (u) { if (!d.password) delete d.password; await api(`/users/${u.id}`, 'PUT', d); } else await api('/users', 'POST', d); m.close(); toast('Usuario guardado'); vUsuarios(); }));
  };
  $('#nu').onclick = () => edit(); $$('tr[data-id]').forEach((r) => r.onclick = () => edit(us.find((u) => u.id === Number(r.dataset.id))));
}

// ============ CONFIGURACION ============
async function vConfig() {
  const s = await api('/settings');
  const inp = (k, l, t = 'text') => `<div><label>${l}</label><input name="${k}" type="${t}" value="${esc(s[k])}" ${t === 'password' ? 'autocomplete="new-password"' : ''}></div>`;
  main().innerHTML = `<form class="card"><h2>Configuración</h2><div class="grid">${inp('clinica_nombre', 'Nombre de la clínica')}${inp('clinica_tel', 'Teléfono')}<div class="full">${inp('clinica_direccion', 'Dirección')}</div>
  ${inp('meses_renovacion', 'Renovación de plantillas (meses)', 'number')}${inp('aviso_dias', 'Avisar con (días de anticipación)', 'number')}${inp('dias_anticipacion_max', 'Máx. días de anticipación para turnos web', 'number')}
  <label class="chk"><input type="checkbox" name="auto_recordatorios" ${s.auto_recordatorios === '1' ? 'checked' : ''}> Enviar automáticamente recordatorio el día anterior al turno</label>
  <label class="chk"><input type="checkbox" name="auto_renovaciones" ${s.auto_renovaciones === '1' ? 'checked' : ''}> Enviar automáticamente avisos de renovación de plantillas (09:00)</label></div>
  <h3 style="margin-top:18px">Mensajes</h3><p class="small mut">Variables: {nombre} {clinica} {tel} {direccion} {fecha} {hora} {profesional} {tipo} {entrega}</p><div class="grid">
  <div class="full"><label>Confirmación de turno</label><textarea name="msg_confirmacion">${esc(s.msg_confirmacion)}</textarea></div><div class="full"><label>Recordatorio de turno</label><textarea name="msg_recordatorio">${esc(s.msg_recordatorio)}</textarea></div><div class="full"><label>Renovación de plantillas</label><textarea name="msg_renovacion">${esc(s.msg_renovacion)}</textarea></div></div>
  <h3 style="margin-top:18px">Envío de email (SMTP)</h3><div class="grid">${inp('smtp_host', 'Servidor SMTP')}${inp('smtp_port', 'Puerto', 'number')}${inp('smtp_user', 'Usuario')}${inp('smtp_pass', 'Contraseña', 'password')}${inp('smtp_from', 'Remitente (From)')}</div>
  <h3 style="margin-top:18px">WhatsApp (API Cloud de Meta)</h3><p class="small mut">Sin estos datos el sistema deja los avisos “manuales” con un botón que abre WhatsApp con el mensaje listo.</p><div class="grid">${inp('wa_phone_id', 'Phone number ID')}${inp('wa_token', 'Token de acceso', 'password')}</div>
  <div class="row end" style="margin-top:16px"><button class="btn">Guardar configuración</button></div></form>`;
  $('form').addEventListener('submit', guard(async (e) => { e.preventDefault(); const d = formData(e.target); d.auto_recordatorios = d.auto_recordatorios ? '1' : '0'; d.auto_renovaciones = d.auto_renovaciones ? '1' : '0'; await api('/settings', 'PUT', d); toast('Configuración guardada'); }));
}

boot();
