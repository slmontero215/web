// Envio de avisos por email (SMTP) y WhatsApp (API Cloud de Meta). Sin credenciales queda registrado como "manual".
const nodemailer = require('nodemailer');
const { q1, run, getSettings } = require('./db');

// Normaliza un celular argentino al formato internacional de WhatsApp (549 + area + numero, sin 0 ni 15)
function normalizarCelular(raw) {
  let d = String(raw || '').replace(/\D/g, '').replace(/^0+/, '');
  if (d.startsWith('54')) d = d.slice(2);
  if (d.startsWith('9') && d.length === 11) d = d.slice(1);
  if (d.length === 12) for (const a of [2, 3, 4]) if (d.slice(a, a + 2) === '15') { d = d.slice(0, a) + d.slice(a + 2); break; }
  return d.length === 10 ? `549${d}` : null;
}

function armar(tipo, p, vars, s) {
  const base = { nombre: p.nombre || p.apellido, clinica: s.clinica_nombre, tel: s.clinica_tel, direccion: s.clinica_direccion, ...vars };
  const tpl = { confirmacion: s.msg_confirmacion, renovacion: s.msg_renovacion, recordatorio: s.msg_recordatorio }[tipo] || '';
  const mensaje = tpl.replace(/\{(\w+)\}/g, (_, k) => (base[k] ?? ''));
  const asunto = { confirmacion: 'Turno confirmado', renovacion: 'Renovación de plantillas ortopédicas', recordatorio: 'Recordatorio de turno' }[tipo] + ` - ${s.clinica_nombre}`;
  return { mensaje, asunto };
}

function log(patientId, tipo, canal, destino, asunto, mensaje, estado, error) {
  run('INSERT INTO notificaciones(patient_id,tipo,canal,destino,asunto,mensaje,estado,error) VALUES(?,?,?,?,?,?,?,?)', patientId, tipo, canal, destino, asunto, mensaje, estado, error || null);
}

async function enviarEmail(s, to, asunto, texto) {
  const t = nodemailer.createTransport({ host: s.smtp_host, port: Number(s.smtp_port) || 587, secure: Number(s.smtp_port) === 465, auth: s.smtp_user ? { user: s.smtp_user, pass: s.smtp_pass } : undefined });
  await t.sendMail({ from: s.smtp_from || s.smtp_user, to, subject: asunto, text: texto });
}
async function enviarWhatsapp(s, to, texto) {
  const r = await fetch(`https://graph.facebook.com/v20.0/${encodeURIComponent(s.wa_phone_id)}/messages`, {
    method: 'POST', headers: { Authorization: `Bearer ${s.wa_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'text', text: { body: texto } }), signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error(`WhatsApp ${r.status}: ${(await r.text()).slice(0, 200)}`);
}

// Devuelve [{canal, estado, destino, mensaje}] y deja constancia en la tabla notificaciones.
async function enviar(p, tipo, vars = {}, claveTipo) {
  const s = getSettings(); const { mensaje, asunto } = armar(tipo, p, vars, s);
  const pref = p.notificar || 'ambos'; const out = []; const clave = claveTipo || tipo;
  if (pref === 'ninguno') return out;
  if (['email', 'ambos'].includes(pref) && p.email) {
    let estado = 'manual', error = null;
    if (s.smtp_host) { try { await enviarEmail(s, p.email, asunto, mensaje); estado = 'enviado'; } catch (e) { estado = 'error'; error = e.message; } }
    log(p.id, clave, 'email', p.email, asunto, mensaje, estado, error); out.push({ canal: 'email', estado, destino: p.email, error });
  }
  if (['whatsapp', 'ambos'].includes(pref)) {
    const num = normalizarCelular(p.celular || p.telefono);
    if (num) {
      let estado = 'manual', error = null;
      if (s.wa_token && s.wa_phone_id) { try { await enviarWhatsapp(s, num, mensaje); estado = 'enviado'; } catch (e) { estado = 'error'; error = e.message; } }
      log(p.id, clave, 'whatsapp', num, asunto, mensaje, estado, error); out.push({ canal: 'whatsapp', estado, destino: num, error });
    }
  }
  if (!out.length) log(p.id, clave, 'ninguno', null, asunto, mensaje, 'error', 'El paciente no tiene email ni celular válido');
  return out;
}

module.exports = { enviar, normalizarCelular };
