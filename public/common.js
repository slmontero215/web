// Utilidades compartidas por el panel del personal y el portal de pacientes.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s) => new Date(`${s}T12:00:00`);
const hoy = () => iso(new Date());
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
const fmtFecha = (s) => (s ? s.split('-').reverse().join('/') : '—');
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const TIPOS = { estudio_pisada: 'Estudio de la pisada', pedicura: 'Pedicuría / podología', control: 'Control', entrega_plantillas: 'Entrega de plantillas', otro: 'Otro' };
const ESTADOS = { pendiente: 'Pendiente', confirmado: 'Confirmado', en_espera: 'En espera', atendiendo: 'Atendiendo', atendido: 'Terminado', ausente: 'Ausente', cancelado: 'Cancelado' };

async function api(path, method = 'GET', body, isForm) {
  const opt = { method, headers: {}, credentials: 'same-origin' };
  if (body && !isForm) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
  if (body && isForm) opt.body = body;
  const r = await fetch(`/api${path}`, opt);
  let data = null; try { data = await r.json(); } catch { /* sin cuerpo */ }
  if (!r.ok) { const e = new Error(data?.error || `Error ${r.status}`); e.status = r.status; throw e; }
  return data;
}
function toast(msg, err) {
  const t = document.createElement('div'); t.className = `toast${err ? ' err' : ''}`; t.textContent = msg; document.body.appendChild(t);
  setTimeout(() => t.remove(), err ? 5000 : 3000);
}
const guard = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { if (e.status === 401) location.reload(); else toast(e.message, true); } };

function modal(html, { large } = {}) {
  const ov = document.createElement('div'); ov.className = 'ov';
  ov.innerHTML = `<div class="modal${large ? ' lg' : ''}" role="dialog" aria-modal="true">${html}</div>`;
  const close = () => ov.remove();
  ov.addEventListener('mousedown', (e) => { if (e.target === ov) close(); });
  document.body.appendChild(ov);
  $$('[data-close]', ov).forEach((b) => b.addEventListener('click', close));
  return { el: ov, close, $: (s) => $(s, ov), $$: (s) => $$(s, ov) };
}
function formData(form) {
  const o = {};
  for (const el of $$('input,select,textarea', form)) {
    if (!el.name) continue;
    if (el.type === 'checkbox') o[el.name] = el.checked ? 1 : 0;
    else if (el.type === 'radio') { if (el.checked) o[el.name] = el.value; } else o[el.name] = el.value;
  }
  return o;
}
const opts = (list, sel, blank) => (blank != null ? `<option value="">${esc(blank)}</option>` : '') + list.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(sel) ? ' selected' : ''}>${esc(l)}</option>`).join('');
const fotoUrl = (p) => (p && p.foto ? `/api/professionals/${p.id}/foto?v=${encodeURIComponent(p.foto)}` : '/avatar.svg');
const avatar = (p, cls = '') => `<img class="av ${cls}" src="${fotoUrl(p)}" alt="${esc(p?.nombre || '')}" loading="lazy">`;
const telLimpio = (s) => String(s || '').replace(/[^\d+]/g, '');
const waLink = (num, texto) => `https://wa.me/${num}?text=${encodeURIComponent(texto)}`;
