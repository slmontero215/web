// Base de DEMOSTRACION con datos totalmente inventados (ningun dato real de pacientes).
// Se ejecuta solo si DEMO_SEED=1 y la base esta vacia (en hosting gratuito el disco se borra al reiniciar).
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { q1, run, tx } = require('./db');

const hash = (p) => { const salt = crypto.randomBytes(16).toString('hex'); return `${salt}:${crypto.scryptSync(p, salt, 64).toString('hex')}`; };
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d; };
const habil = (n) => { const d = addDays(n); while (d.getDay() === 0) d.setDate(d.getDate() + 1); return iso(d); }; // sin domingos

module.exports = function seedDemo() {
  if (q1('SELECT 1 FROM patients LIMIT 1') || q1('SELECT 1 FROM professionals LIMIT 1')) return; // ya tiene datos
  const pass = process.env.DEMO_PASS || crypto.randomBytes(5).toString('base64url');
  const F = '[["08:30","12:30"],["16:00","20:00"]]';

  tx(() => {
    const prof = (nombre, tipo, intervalo) => Number(run('INSERT INTO professionals(nombre,tipo,intervalo,dias,franjas) VALUES(?,?,?,?,?)', nombre, tipo, intervalo, '1,2,3,4,5', F).lastInsertRowid);
    const p1 = prof('Dr. Martín Ejemplo', 'ortesista', 30), p2 = prof('Lic. Laura Demo', 'ortesista', 30), p3 = prof('Podóloga Sofía Prueba', 'pedicura', 30);
    run("INSERT INTO derivantes(tipo,nombre,especialidad) VALUES('medico','Dr. Carlos Traumatólogo','Traumatología')");
    run("INSERT INTO derivantes(tipo,nombre,especialidad) VALUES('kinesiologo','Lic. Ana Kinesióloga','Kinesiología')");

    const nombres = [
      ['Gómez', 'Lucía', 'F'], ['Pérez', 'Martín', 'M'], ['Rodríguez', 'Camila', 'F'], ['Fernández', 'Julián', 'M'], ['López', 'Valentina', 'F'], ['Díaz', 'Mateo', 'M'],
      ['Sosa', 'Florencia', 'F'], ['Romero', 'Tomás', 'M'], ['Álvarez', 'Julieta', 'F'], ['Torres', 'Nicolás', 'M'], ['Ruiz', 'Agustina', 'F'], ['Benítez', 'Santiago', 'M'],
    ];
    const pac = nombres.map(([ap, no, sx], i) => Number(run(`INSERT INTO patients(apellido,nombre,dni,sexo,fecha_nac,fecha_alta,direccion,localidad,provincia,celular,email,obra_social,diabetico,actividad_fisica,actividad_tipo,notificar)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, ap, no, String(30000001 + i), sx, `${1960 + i * 4}-0${(i % 9) + 1}-1${i % 9}`, iso(addDays(-200 + i * 7)), `Calle Demo ${100 + i}`, 'Santa Rosa', 'La Pampa',
      `29540000${String(10 + i)}`, `demo${i + 1}@example.com`, ['PAMI', 'OSDE', 'SEMPRE', ''][i % 4], i % 5 === 0 ? 1 : 0, i % 3 === 0 ? 1 : 0, i % 3 === 0 ? 'Running' : null, 'email').lastInsertRowid));

    // Historia clinica de ejemplo
    const tiposPie = ['Cavo 1º', 'Plano 2º', 'Normal', 'Plano 1º'];
    pac.slice(0, 8).forEach((pid, i) => {
      const f = iso(addDays(-120 + i * 9));
      run('INSERT INTO estudios(patient_id,professional_id,fecha,tipo_pisada,tipo_pie,pie_der,pie_izq,peso,estatura,nro_calzado,observaciones,origen) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
        pid, i % 2 ? p2 : p1, f, ['Pronador (ambos)', 'Supinador (ambos)', 'Neutro (ambos)'][i % 3], `${tiposPie[i % 4]} (ambos)`, tiposPie[i % 4], tiposPie[i % 4], 60 + i * 4, 1.6 + i * 0.02, String(36 + i), 'Estudio de ejemplo (datos inventados).', 'manual');
      run("INSERT INTO atenciones(patient_id,professional_id,fecha,tipo,titulo,detalle) VALUES(?,?,?,'estudio_pisada','Estudio de la pisada',?)", pid, i % 2 ? p2 : p1, f, `Pisada: ${['Pronador', 'Supinador', 'Neutro'][i % 3]}\nPie: ${tiposPie[i % 4]} (ambos)`);
      run('INSERT INTO plantillas(patient_id,fecha_entrega,renovar_meses,nota) VALUES(?,?,12,?)', pid, f, 'Plantillas de ejemplo');
    });
    run("INSERT INTO atenciones(patient_id,professional_id,fecha,tipo,titulo,detalle) VALUES(?,?,?,'pedicura','Quiropodia','Tratamiento de ejemplo.')", pac[9], p3, iso(addDays(-15)));

    // Turnos de ejemplo en los proximos dias habiles
    const slots = [[0, p1, '09:00', 0], [0, p1, '09:30', 1], [0, p2, '10:00', 2], [0, p3, '09:00', 3], [1, p1, '10:30', 4], [1, p2, '16:00', 5], [1, p3, '16:30', 6], [2, p1, '17:00', 7], [2, p2, '09:00', 8], [3, p3, '10:00', 9]];
    for (const [d, pr, h, k] of slots) run("INSERT INTO appointments(patient_id,professional_id,fecha,hora,tipo,estado,origen) VALUES(?,?,?,?,?,'confirmado','operador')", pac[k], pr, habil(d), h, pr === p3 ? 'pedicura' : 'estudio_pisada');

    // Usuarios de demostracion
    run("INSERT INTO users(username,pass,role,nombre) VALUES('recepcion',?, 'operador','Recepción (demo)')", hash(pass));
    run("INSERT INTO users(username,pass,role,nombre,professional_id) VALUES('dr.ejemplo',?, 'profesional','Dr. Martín Ejemplo',?)", hash(pass), p1);
    const pid = Number(run(`INSERT INTO patients(apellido,nombre,dni,sexo,fecha_nac,fecha_alta,celular,email,notificar) VALUES('Paciente','Demo','39999999','F','1990-01-01',?, '2954000000','paciente.demo@example.com','email')`, iso(new Date())).lastInsertRowid);
    run("INSERT INTO users(username,pass,role,nombre,patient_id) VALUES('paciente.demo@example.com',?, 'paciente','Paciente Demo',?)", hash(pass), pid);
  });

  // Feriados nacionales (2026 y 2027)
  try { spawnSync(process.execPath, [require('path').join(__dirname, 'feriados.js'), '2026', '2027'], { stdio: 'ignore' }); } catch { /* opcional */ }

  console.log('\n=== DEMO cargada con datos inventados ===');
  console.log('  Personal : recepcion / dr.ejemplo  (clave DEMO_PASS) -> /personal');
  console.log('  Admin    : admin (clave ADMIN_PASSWORD)');
  console.log('  Paciente : paciente.demo@example.com (clave DEMO_PASS) -> pagina principal');
  if (!process.env.DEMO_PASS) console.log(`  DEMO_PASS no definida; clave generada: ${pass}`);
  console.log('=========================================\n');
};
