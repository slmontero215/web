// Portal del paciente: registro, grilla de turnos, confirmacion (con aviso por WhatsApp / email) y mis turnos.
const app = $('#app'); let U = null, INFO = {};
const T3 = { estudio_pisada: 'Estudio de la pisada (plantillas)', pedicura: 'Pedicuría / podología', control: 'Control' };

async function boot() {
  const me = await api('/me'); INFO = me.clinica || {};
  if (!me.user) return entrada();
  if (me.user.role !== 'paciente') { location.href = '/personal'; return; }
  U = me.user; portal();
}
const head = (extra = '') => `<header class="top"><img src="/logo.jpg" alt="Ortopedia Neo"><span class="sp"></span>${extra}</header>`;

function entrada(tab = 'login') {
  app.innerHTML = `${head('<a href="/personal" class="who" style="color:#fff">Acceso del personal</a>')}<main style="max-width:800px"><section class="hero"><h1>Cuidamos tus pies, paso a paso</h1><p>Pedí tu turno online para el estudio de la pisada, plantillas ortopédicas o pedicuría. Confirmás en segundos y te avisamos por WhatsApp o email.</p><span class="pill">${esc(INFO.direccion || "")}</span><span class="pill">Tel. ${esc(INFO.tel || "")}</span></section>
  <div class="card"><h2>Ingresá o creá tu cuenta</h2>
  <div class="tabs2"><button data-t="login" class="${tab === 'login' ? 'on' : ''}">Ya tengo cuenta</button><button data-t="reg" class="${tab === 'reg' ? 'on' : ''}">Registrarme</button></div><div id="tc"></div></div></main>`;
  $$('[data-t]').forEach((b) => b.onclick = () => entrada(b.dataset.t));
  if (tab === 'login') {
    $('#tc').innerHTML = `<form><div class="grid"><div><label>Email</label><input name="username" type="email" autocomplete="username" required></div><div><label>Contraseña</label><input name="password" type="password" autocomplete="current-password" required></div></div><div class="row end" style="margin-top:14px"><button class="btn">Ingresar</button></div></form>`;
    $('#tc form').addEventListener('submit', guard(async (e) => { e.preventDefault(); await api('/login', 'POST', formData(e.target)); boot(); }));
  } else {
    $('#tc').innerHTML = `<p class="small mut">Si ya sos paciente de la clínica, usá el mismo DNI y fecha de nacimiento y se vincula tu historia.</p><form><div class="grid">
      <div><label>Apellido *</label><input name="apellido" required></div><div><label>Nombre *</label><input name="nombre" required></div>
      <div><label>DNI *</label><input name="dni" inputmode="numeric" required></div><div><label>Fecha de nacimiento *</label><input type="date" name="fecha_nac" required></div>
      <div><label>Sexo</label><select name="sexo"><option value="">—</option><option value="F">Femenino</option><option value="M">Masculino</option></select></div>
      <div><label>Celular (WhatsApp) *</label><input name="celular" placeholder="2954 454333" required></div>
      <div><label>Email * (será tu usuario)</label><input type="email" name="email" autocomplete="username" required></div><div><label>Contraseña * (mín. 8)</label><input type="password" name="password" minlength="8" autocomplete="new-password" required></div>
      <div class="full"><label>Dirección</label><input name="direccion"></div><div><label>Localidad</label><input name="localidad"></div><div><label>Obra social</label><input name="obra_social"></div>
      <label class="chk"><input type="checkbox" name="diabetico"> Soy diabético/a</label><label class="chk"><input type="checkbox" name="actividad_fisica" id="af"> Hago actividad física</label>
      <div><label>¿Cuál?</label><input name="actividad_tipo" placeholder="Running, fútbol, caminata…"></div>
      <div class="full"><label>Quiero recibir avisos por</label><select name="notificar"><option value="ambos">WhatsApp y email</option><option value="whatsapp">Solo WhatsApp</option><option value="email">Solo email</option></select></div></div>
      <div class="row end" style="margin-top:14px"><button class="btn">Crear mi cuenta</button></div></form>`;
    $('#tc form').addEventListener('submit', guard(async (e) => { e.preventDefault(); await api('/register', 'POST', formData(e.target)); toast('¡Cuenta creada!'); boot(); }));
  }
}

function portal(tab = 'turno') {
  app.innerHTML = `${head(`<span class="who">Hola, ${esc(U.nombre)}</span><button class="btn sec sm" id="out">Salir</button>`)}<main style="max-width:980px">
  <div class="tabs2">${[['turno', 'Sacar turno'], ['mis', 'Mis turnos'], ['datos', 'Mis datos']].map(([k, l]) => `<button data-t="${k}" class="${k === tab ? 'on' : ''}">${l}</button>`).join('')}</div><div id="pc"></div></main>`;
  $('#out').onclick = guard(async () => { await api('/logout', 'POST'); location.reload(); });
  $$('[data-t]').forEach((b) => b.onclick = () => portal(b.dataset.t));
  ({ turno: pTurno, mis: pMis, datos: pDatos }[tab])();
}

async function pTurno() {
  const profs = await api('/professionals'); const st = { prof: profs[0]?.id, desde: hoy(), tipo: 'estudio_pisada' };
  $('#pc').innerHTML = `<div class="card"><div class="grid"><div><label>¿Qué necesitás?</label><select id="tp">${opts(Object.entries(T3), st.tipo)}</select></div>
    </div><label style="margin-top:14px">Elegí con quién</label><div class="profs" id="prs"></div></div><div class="card"><div class="row"><button class="btn sec sm" id="pv">◀ Semana anterior</button><span class="grow" id="rg" style="text-align:center;font-weight:700"></span><button class="btn sec sm" id="nx">Semana siguiente ▶</button></div><div id="wk" style="margin-top:12px"></div></div>`;
  const filtraProfs = () => { const tp = $('#tp').value; const rec = profs.filter((p) => (tp === 'pedicura') === (p.tipo === 'pedicura')); const lista = rec.length ? rec : profs; st.prof = lista.find((p) => p.id === st.prof)?.id || lista[0]?.id; $('#prs').innerHTML = lista.map((p) => `<button type="button" class="pcard ${p.id === st.prof ? 'on' : ''}" data-p="${p.id}">${avatar(p, 'md')}<span>${esc(p.nombre)}</span></button>`).join(''); $$('[data-p]').forEach((b) => b.onclick = () => { st.prof = Number(b.dataset.p); $$('[data-p]').forEach((x) => x.classList.toggle('on', x === b)); carga(); }); };
  const carga = guard(async () => {
    if (!st.prof) { $('#wk').innerHTML = '<p class="mut">No hay profesionales disponibles para sacar turno online. Llamá al ' + esc(INFO.tel || '') + '.</p>'; return; }
    const dias = await api(`/slots?professional_id=${st.prof}&from=${st.desde}&days=7`);
    $('#rg').textContent = `${fmtFecha(st.desde)} al ${fmtFecha(addDays(st.desde, 6))}`; $('#pv').disabled = st.desde <= hoy();
    const algun = dias.some((d) => d.libres.length);
    const celdas = (d) => [...d.libres.map((h) => [h, 1]), ...(d.ocupados || []).map((h) => [h, 0])].sort((a, b) => a[0].localeCompare(b[0])).map(([h, libre]) => libre ? `<button data-f="${d.fecha}" data-h="${h}">${h}</button>` : `<button class="tomado" disabled title="Turno tomado">${h}</button>`).join('');
    $('#wk').innerHTML = `<div class="week">${dias.map((d) => `<div class="day"><h4>${DIAS[parse(d.fecha).getDay()]} ${parse(d.fecha).getDate()}/${parse(d.fecha).getMonth() + 1}</h4>${celdas(d) || '<span class="small mut">Sin turnos</span>'}</div>`).join('')}</div><p class="leyenda"><span class="lg libre"></span> Libre <span class="lg tomado"></span> Tomado</p>${algun ? '' : '<p class="mut">No hay horarios libres esta semana. Probá con la siguiente.</p>'}`;
    $$('[data-h]').forEach((b) => b.onclick = () => confirmar(b.dataset.f, b.dataset.h));
  });
  const confirmar = (f, h) => {
    const pr = profs.find((p) => p.id === st.prof);
    const m = modal(`<h2>Confirmá tu turno</h2><div class="row" style="flex-wrap:nowrap">${avatar(pr, 'md')}<p><b>${esc(T3[st.tipo])}</b><br>${esc(pr.nombre)}<br>${DIAS[parse(f).getDay()]} ${fmtFecha(f)} a las <b>${h} hs</b><br><span class="small mut">${esc(INFO.direccion || '')}</span></p></div><p class="small">Al confirmar te enviamos el aviso por WhatsApp y/o email según tus preferencias.</p>
      <div class="row end"><button class="btn sec" data-close>Volver</button><button class="btn ver" id="ok">Confirmar turno</button></div>`);
    m.$('#ok').onclick = guard(async () => { m.$('#ok').disabled = true; try { await api('/mis-turnos', 'POST', { professional_id: st.prof, fecha: f, hora: h, tipo: st.tipo }); m.close(); toast('¡Turno confirmado! Te enviamos el aviso.'); portal('mis'); } catch (e) { m.$('#ok').disabled = false; if (e.status === 409) { m.close(); carga(); } throw e; } });
  };
  $('#tp').onchange = (e) => { st.tipo = e.target.value; filtraProfs(); carga(); };
  $('#pv').onclick = () => { st.desde = addDays(st.desde, -7); if (st.desde < hoy()) st.desde = hoy(); carga(); }; $('#nx').onclick = () => { st.desde = addDays(st.desde, 7); carga(); };
  filtraProfs(); carga();
}
async function pMis() {
  const ts = await api('/mis-turnos');
  $('#pc').innerHTML = `<div class="card"><h2>Mis turnos</h2><table><thead><tr><th>Fecha</th><th>Hora</th><th>Profesional</th><th>Tipo</th><th>Estado</th><th></th></tr></thead><tbody>${ts.map((t) => `<tr><td>${fmtFecha(t.fecha)}</td><td>${esc(t.hora)}</td><td>${esc(t.profesional)}</td><td>${esc(T3[t.tipo] || TIPOS[t.tipo] || '')}</td><td><span class="badge b-${t.estado}">${ESTADOS[t.estado]}</span></td><td>${['pendiente', 'confirmado'].includes(t.estado) && t.fecha >= hoy() ? `<button class="btn neg sm" data-c="${t.id}">Cancelar</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="6" class="mut">Todavía no tenés turnos.</td></tr>'}</tbody></table></div>`;
  $$('[data-c]').forEach((b) => b.onclick = guard(async () => { if (!confirm('¿Querés cancelar este turno?')) return; await api(`/mis-turnos/${b.dataset.c}/cancelar`, 'POST'); toast('Turno cancelado'); pMis(); }));
}
async function pDatos() {
  const p = await api('/mi-perfil');
  $('#pc').innerHTML = `<form class="card"><h2>Mis datos</h2><p class="mut small">${esc(p.apellido)} ${esc(p.nombre)} · DNI ${esc(p.dni || '')}. Para corregir nombre, DNI o fecha de nacimiento comunicate con la clínica.</p><div class="grid">
    <div class="full"><label>Dirección</label><input name="direccion" value="${esc(p.direccion)}"></div><div><label>Localidad</label><input name="localidad" value="${esc(p.localidad)}"></div>
    <div><label>Celular (WhatsApp)</label><input name="celular" value="${esc(p.celular)}"></div><div><label>Teléfono fijo</label><input name="telefono" value="${esc(p.telefono)}"></div><div><label>Obra social</label><input name="obra_social" value="${esc(p.obra_social)}"></div>
    <label class="chk"><input type="checkbox" name="diabetico" ${p.diabetico ? 'checked' : ''}> Soy diabético/a</label><label class="chk"><input type="checkbox" name="actividad_fisica" ${p.actividad_fisica ? 'checked' : ''}> Hago actividad física</label>
    <div><label>¿Cuál?</label><input name="actividad_tipo" value="${esc(p.actividad_tipo)}"></div>
    <div><label>Avisos por</label><select name="notificar">${opts([['ambos', 'WhatsApp y email'], ['whatsapp', 'Solo WhatsApp'], ['email', 'Solo email']], p.notificar)}</select></div></div>
    <div class="row end" style="margin-top:14px"><button class="btn">Guardar</button></div></form>`;
  $('#pc form').addEventListener('submit', guard(async (e) => { e.preventDefault(); await api('/mi-perfil', 'PUT', formData(e.target)); toast('Datos guardados'); }));
}
boot();
