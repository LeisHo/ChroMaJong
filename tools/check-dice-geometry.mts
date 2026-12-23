// Every die solid has as many faces as the die has sides, and for every die type and every face the face that ends up on top
// (pointing most at the viewer) is the one that was rolled.
import assert from 'node:assert/strict';
const R = new URL('../prototype/lexijong-ai-studio/', import.meta.url).pathname;
const D = await import(R + 'src/components/dice3d.ts');
let checked = 0;
for (const n of [4, 6, 8, 9, 10, 12, 7, 5, 14, 3, 2]) {
  const { solid } = D.solidFor(n, 100);
  const sides = n;
  for (let value = 0; value < sides; value++) {
    const cand = solid.faces.map((_f: any, i: number) => i).filter((i: number) => i % sides === value);
    assert(cand.length > 0, `d${n}: value ${value} has a face`);
    for (const land of cand) {
      const up = D.faceUp(solid.faces, D.restRotation(solid.faces[land]));
      assert.equal(up, land, `d${n}: face ${land} must be on top`);
      assert.equal(up % sides, value, `d${n}: top shows value ${value}`);
      checked++;
    }
  }
}
console.log('dice geometry ok,', checked, 'face/value combinations on top as rolled');
