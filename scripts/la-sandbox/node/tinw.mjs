// node tinw.mjs <name> [maxTriangles]  — Delatin with a per-pixel error weight (stop when weighted error <= 1)
import fs from 'node:fs';
const src = fs.readFileSync(new URL('./node_modules/delatin/index.js', import.meta.url), 'utf8')
  .replace('const dz = Math.abs(z - this.heightAt(x, y));', 'const dz = Math.abs(z - this.heightAt(x, y)) * this.weight[this.width * y + x];');
if (!src.includes('this.weight[')) throw new Error('patch failed');
fs.writeFileSync(new URL('./delatin_w.mjs', import.meta.url), src);
const { default: Delatin } = await import('./delatin_w.mjs');
const [name, maxTriS] = process.argv.slice(2);
const [W, H] = fs.readFileSync(`work/${name}.txt`, 'utf8').trim().split(' ').map(Number);
const rd = (ext) => { const b = fs.readFileSync(`work/${name}.${ext}`); return new Float32Array(b.buffer, b.byteOffset, W * H); };
const heights = rd('f32'), weight = rd('w32');
const t = Date.now();
// the constructor triangulates immediately, so the weight must exist first
class WDelatin extends Delatin { constructor(d, w, h) { Delatin.prototype.weight = weight; super(d, w, h); } }
const tin = new WDelatin(heights, W, H);
const maxTri = Number(maxTriS || 0);
if (maxTri) { while (tin.getMaxError() > 1 && tin.triangles.length / 3 < maxTri) tin.refine(); } else tin.run(1);
const coords = Uint32Array.from(tin.coords), tris = Uint32Array.from(tin.triangles);
fs.writeFileSync(`work/${name}.coords.u32`, Buffer.from(coords.buffer));
fs.writeFileSync(`work/${name}.tris.u32`, Buffer.from(tris.buffer));
console.log(name, 'verts', coords.length / 2, 'tris', tris.length / 3, 'weightedMaxErr', tin.getMaxError().toFixed(2), (Date.now() - t) + 'ms');
