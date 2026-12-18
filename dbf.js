// Lector minimo de archivos .DBF/.FPT de Visual FoxPro (solo lectura).
const fs = require('fs');
const path = require('path');

function readDbf(file, { includeDeleted = false, encoding = 'latin1' } = {}) {
  const b = fs.readFileSync(file);
  const n = b.readUInt32LE(4), hl = b.readUInt16LE(8), rl = b.readUInt16LE(10);
  if (!rl || hl + n * rl > b.length + rl) throw new Error('No es un DBF valido: ' + file);
  const fields = [];
  let off = 1;
  for (let o = 32; o < hl && b[o] !== 0x0d; o += 32) {
    const len = b[o + 16];
    fields.push({
      name: b.toString('latin1', o, o + 11).replace(/\0.*/, ''),
      type: String.fromCharCode(b[o + 11]), len, dec: b[o + 17], off,
    });
    off += len;
  }
  let memo = null, blockSize = 0;
  // El memo vive en .FPT (tablas), .SCT (formularios), .FRT (reportes), .VCT (clases)...
  const base = file.replace(/\.[^.\\/]+$/, '');
  const fptFile = ['FPT', 'fpt', 'SCT', 'sct', 'FRT', 'frt', 'VCT', 'vct'].map(e => `${base}.${e}`).find(f => fs.existsSync(f));
  if (fptFile && fields.some(f => f.type === 'M')) {
    memo = fs.readFileSync(fptFile);
    blockSize = memo.readUInt16BE(6) || 64;
  }
  const dec = new TextDecoder(encoding);
  const rows = [];
  for (let i = 0; i < n; i++) {
    const p = hl + i * rl;
    const deleted = b[p] === 0x2a;
    if (deleted && !includeDeleted) continue;
    const r = {};
    for (const f of fields) {
      const raw = b.subarray(p + f.off, p + f.off + f.len);
      let v;
      if (f.type === 'C') v = dec.decode(raw).replace(/\0/g, '').trim();
      else if (f.type === 'N' || f.type === 'F') { const t = dec.decode(raw).trim(); v = t === '' ? 0 : Number(t); if (Number.isNaN(v)) v = 0; }
      else if (f.type === 'D') { const t = dec.decode(raw).trim(); v = /^\d{8}$/.test(t) && t !== '00000000' ? `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}` : null; }
      else if (f.type === 'L') v = 'TtYy'.includes(String.fromCharCode(raw[0]));
      else if (f.type === 'M') {
        let blk = f.len === 4 ? raw.readUInt32LE(0) : Number(dec.decode(raw).trim() || 0);
        v = '';
        if (memo && blk > 0) {
          const mo = blk * blockSize;
          if (mo + 8 <= memo.length) {
            const len = memo.readUInt32BE(mo + 4);
            v = dec.decode(memo.subarray(mo + 8, mo + 8 + len)).replace(/\0/g, '').trim();
          }
        }
      } else v = dec.decode(raw).trim();
      r[f.name] = v;
    }
    rows.push(r);
  }
  return { fields, rows };
}

module.exports = { readDbf };

if (require.main === module) {
  const [file, count = '3'] = process.argv.slice(2);
  const { fields, rows } = readDbf(path.resolve(file));
  console.log(fields.map(f => f.name).join(' '));
  console.log('total', rows.length);
  console.log(JSON.stringify(rows.slice(-Number(count)), null, 1));
}

