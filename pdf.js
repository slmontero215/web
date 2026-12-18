// Extrae datos de un PDF de estudio de la pisada (baropodometria). Los PDF escaneados (imagenes) no tienen texto:
// en ese caso se devuelve texto_vacio y el operador completa los datos a mano.
const pdfParse = require('pdf-parse/lib/pdf-parse.js');

const toIso = (s) => {
  const m = String(s || '').match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/); if (!m) return null;
  const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  return `${y}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
};
const pick = (t, re) => (t.match(re)?.[1] || '').replace(/\s+/g, ' ').trim() || null;

async function extractStudy(buffer) {
  let text = '';
  try { text = (await pdfParse(buffer)).text || ''; } catch { text = ''; }
  const t = text.replace(/\r/g, '');
  const pisada = [...new Set((t.match(/pronador(?:a)?|supinador(?:a)?|neutr[oa]/gi) || []).map((x) => x.toLowerCase().replace(/a$/, 'a')))];
  const pie = [...new Set((t.match(/(?:pie\s+)?(?:plano|cavo)(?:\s*(?:de\s*)?(?:grado\s*)?[1-3]\S?)?/gi) || []).map((x) => x.trim().toLowerCase()))];
  return {
    texto: t.trim().slice(0, 20000),
    nombre: pick(t, /(?:paciente|apellido y nombre|nombre y apellido|nombre)\s*[:\-]\s*([^\n]{3,80})/i),
    dni: pick(t, /(?:d\.?\s?n\.?\s?i\.?|documento)\s*(?:n[ºo°.]*)?\s*[:\-]?\s*([\d.]{7,11})/i),
    fecha: toIso(pick(t, /fecha(?:\s+del?\s+estudio)?\s*[:\-]?\s*(\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4})/i) || (t.match(/\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{4}/) || [])[0]),
    tipo_pisada: pisada.join(', ') || null,
    tipo_pie: pie.join(', ') || null,
    pie_der: pick(t, /(?:pie\s+)?der(?:echo)?\.?\s*[:\-]\s*([^\n]{2,120})/i),
    pie_izq: pick(t, /(?:pie\s+)?izq(?:uierdo)?\.?\s*[:\-]\s*([^\n]{2,120})/i),
    peso: Number(pick(t, /peso\s*[:\-]?\s*(\d{2,3}(?:[.,]\d+)?)/i)?.replace(',', '.')) || null,
    estatura: Number(pick(t, /(?:altura|estatura|talla)\s*[:\-]?\s*(\d(?:[.,]\d+)?)/i)?.replace(',', '.')) || null,
    nro_calzado: pick(t, /(?:n[ºo°.]*\s*de\s*calzado|calzado)\s*[:\-]?\s*(\d{2}(?:[.,]5)?)/i),
    observaciones: pick(t, /observaciones?\s*[:\-]\s*([\s\S]{3,600}?)(?:\n\s*\n|$)/i),
  };
}
module.exports = { extractStudy };
