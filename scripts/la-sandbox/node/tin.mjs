// node tin.mjs <name> <maxError> [maxTriangles]
import fs from 'node:fs';
import Delatin from 'delatin';
const [name, errS, maxTriS] = process.argv.slice(2);
const [W, H] = fs.readFileSync(`work/${name}.txt`, 'utf8').trim().split(' ').map(Number);
const buf = fs.readFileSync(`work/${name}.f32`);
const heights = new Float32Array(buf.buffer, buf.byteOffset, W * H);
const t = Date.now();
const tin = new Delatin(heights, W, H);
const maxErr = Number(errS), maxTri = Number(maxTriS || 0);
if (maxTri) { while (tin.getMaxError() > maxErr && tin.triangles.length / 3 < maxTri) tin.refine(); }
else tin.run(maxErr);
const coords = Uint32Array.from(tin.coords), tris = Uint32Array.from(tin.triangles);
fs.writeFileSync(`work/${name}.coords.u32`, Buffer.from(coords.buffer));
fs.writeFileSync(`work/${name}.tris.u32`, Buffer.from(tris.buffer));
console.log(name, 'verts', coords.length / 2, 'tris', tris.length / 3, 'maxErr', tin.getMaxError().toFixed(2), 'rmse', tin.getRMSD().toFixed(3), (Date.now() - t) + 'ms');
