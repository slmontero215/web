// Carga feriados nacionales de Argentina (Ley 27.399) en la tabla feriados. Es idempotente.
// Uso: node feriados.js 2026 2027   (calcula inamovibles, trasladables, Carnaval y Semana Santa)
const { db, run, q } = require('./db');

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const add = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
function pascua(y) { // algoritmo gregoriano anual
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(y, mes - 1, dia, 12);
}
// Trasladables: martes/miercoles -> lunes anterior; jueves/viernes -> lunes siguiente; sabado/domingo/lunes quedan.
const trasladar = (d) => { const w = d.getDay(); return w === 2 || w === 3 ? add(d, 1 - w) : w === 4 || w === 5 ? add(d, 8 - w) : d; };

function feriados(y) {
  const P = pascua(y); const D = (m, d) => new Date(y, m - 1, d, 12);
  return [
    [D(1, 1), 'Año Nuevo'], [add(P, -48), 'Carnaval'], [add(P, -47), 'Carnaval'], [D(3, 24), 'Día de la Memoria'], [D(4, 2), 'Día del Veterano y de los Caídos en Malvinas'],
    [add(P, -2), 'Viernes Santo'], [D(5, 1), 'Día del Trabajador'], [D(5, 25), 'Revolución de Mayo'],
    [trasladar(D(6, 17)), 'Paso a la Inmortalidad de Güemes'], [D(6, 20), 'Día de la Bandera'], [D(7, 9), 'Día de la Independencia'],
    [trasladar(D(8, 17)), 'Paso a la Inmortalidad de San Martín'], [trasladar(D(10, 12)), 'Día de la Diversidad Cultural'], [trasladar(D(11, 20)), 'Día de la Soberanía Nacional'],
    [D(12, 8), 'Inmaculada Concepción de María'], [D(12, 25), 'Navidad'],
  ];
}
const anios = process.argv.slice(2).map(Number).filter((y) => y > 2000 && y < 2100);
if (!anios.length) { console.log('Uso: node feriados.js 2026 2027'); process.exit(1); }
for (const y of anios) {
  const lista = feriados(y).sort((a, b) => a[0] - b[0]);
  for (const [d, n] of lista) { run('INSERT INTO feriados(fecha,nombre) VALUES(?,?) ON CONFLICT(fecha) DO UPDATE SET nombre=excluded.nombre', iso(d), n); console.log(iso(d), ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'][d.getDay()], n); }
  const choque = q(`SELECT fecha, COUNT(*) n FROM appointments WHERE fecha IN (${lista.map(() => '?').join(',')}) AND estado<>'cancelado' GROUP BY fecha`, ...lista.map(([d]) => iso(d)));
  if (choque.length) console.log('ATENCIÓN: ya hay turnos en feriados:', choque);
}
