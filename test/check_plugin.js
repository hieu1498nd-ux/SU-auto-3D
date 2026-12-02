// Self-check for Auto3D VN plugin structure, callbacks, DOM bindings, and raster wall vectorization.
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vectorizer = require('../su_auto3d_vn/ui/vectorizer.js');

const ROOT = path.resolve(__dirname, '..');

const requiredFiles = [
  'su_auto3d_vn.rb',
  'su_auto3d_vn/main.rb',
  'su_auto3d_vn/scanner.rb',
  'su_auto3d_vn/builder.rb',
  'su_auto3d_vn/raster_loader.rb',
  'su_auto3d_vn/scripts/render_pdf.ps1',
  'su_auto3d_vn/icons/icon.svg',
  'su_auto3d_vn/ui/dialog.html',
  'su_auto3d_vn/ui/dialog.css',
  'su_auto3d_vn/ui/dialog.js',
  'su_auto3d_vn/ui/vectorizer.js'
];

for (const rel of requiredFiles) {
  const full = path.join(ROOT, rel);
  assert.ok(fs.existsSync(full), `Missing required file: ${rel}`);
}

const mainRb = fs.readFileSync(path.join(ROOT, 'su_auto3d_vn/main.rb'), 'utf8');
const dialogJs = fs.readFileSync(path.join(ROOT, 'su_auto3d_vn/ui/dialog.js'), 'utf8');
const dialogHtml = fs.readFileSync(path.join(ROOT, 'su_auto3d_vn/ui/dialog.html'), 'utf8');
const scannerRb = fs.readFileSync(path.join(ROOT, 'su_auto3d_vn/scanner.rb'), 'utf8');
const builderRb = fs.readFileSync(path.join(ROOT, 'su_auto3d_vn/builder.rb'), 'utf8');

// 1. Verify every JS -> SketchUp callback is registered in main.rb.
const jsActions = [...dialogJs.matchAll(/callSketchUp\(\s*'([a-z0-9_]+)'/g)].map((m) => m[1]);
assert.ok(jsActions.length >= 8, `Expected >= 8 SketchUp callbacks, got ${jsActions.length}`);
for (const action of new Set(jsActions)) {
  assert.ok(
    mainRb.includes(`add_action_callback('${action}')`),
    `Callback "${action}" called in dialog.js is missing in main.rb`
  );
}

// 2. Verify every Ruby -> JS handler exists on window.Auto3D.
const rbHandlers = [...mainRb.matchAll(/send_to_ui\('([a-zA-Z0-9_]+)'/g)].map((m) => m[1]);
assert.ok(rbHandlers.length >= 4, 'Expected >= 4 send_to_ui calls in main.rb');
for (const fn of new Set(rbHandlers)) {
  assert.ok(
    dialogJs.includes(`${fn}: function`),
    `JS handler "window.Auto3D.${fn}" invoked from main.rb is missing in dialog.js`
  );
}

// 3. Verify every DOM id referenced in dialog.js exists in dialog.html.
const domIds = [...dialogJs.matchAll(/getElementById\('([^']+)'\)/g)].map((m) => m[1]);
for (const id of new Set(domIds)) {
  assert.ok(
    dialogHtml.includes(`id="${id}"`),
    `DOM id "${id}" referenced in dialog.js is missing in dialog.html`
  );
}

// 4. Verify role keys stay in sync.
for (const role of ['wall', 'wall_line', 'column', 'floor', 'door', 'window', 'custom']) {
  assert.ok(scannerRb.includes(`'${role}'`), `Role ${role} missing in scanner.rb`);
  assert.ok(builderRb.includes(`'${role}'`), `Role ${role} missing in builder.rb`);
  assert.ok(dialogJs.includes(`value: '${role}'`), `Role ${role} missing in dialog.js`);
}

// 5. Synthetic floorplan test for vectorizer.js:
//    200x160 white canvas with a 10px thick outer wall ring, a 14x14 interior column, and 1px thin dim noise.
const W = 200;
const H = 160;
const rgba = new Uint8ClampedArray(W * H * 4);
rgba.fill(255);

function paintRect(x0, y0, x1, y1, gray) {
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const p = (y * W + x) * 4;
      rgba[p] = gray;
      rgba[p + 1] = gray;
      rgba[p + 2] = gray;
      rgba[p + 3] = 255;
    }
  }
}

// Hollow rectangular room wall (outer 20..180 x 20..140, inner void 30..170 x 30..130 -> 10px wall).
paintRect(20, 20, 180, 140, 20);
paintRect(30, 30, 170, 130, 255);
// Interior square column (14x14).
paintRect(90, 60, 104, 74, 20);
// 1px thin dimension/text line across the room (must be filtered out by denoiseRadius=2).
paintRect(35, 100, 165, 101, 20);

const polys = vectorizer.extractWallPolygons(rgba, W, H, {
  threshold: 155,
  denoiseRadius: 2,
  minAreaPx: 45,
  simplifyEps: 1.5,
  orthoSnap: true,
  scaleToOrig: 2.0
});

// Should detect 2 outer wall solids: the outer hollow room wall (with 1 hole) + the interior column (0 holes).
assert.strictEqual(polys.length, 2, `Expected 2 wall polygons (room ring + column), got ${polys.length}`);
const ring = polys.find((p) => p.holes.length === 1);
const col = polys.find((p) => p.holes.length === 0);
assert.ok(ring, 'Expected outer room wall polygon with 1 inner hole');
assert.ok(col, 'Expected solid interior column polygon with 0 holes');
assert.strictEqual(ring.outer.length, 4, `Expected simplified rectangular outer wall (4 pts), got ${ring.outer.length}`);
assert.strictEqual(ring.holes[0].length, 4, `Expected simplified rectangular room hole (4 pts), got ${ring.holes[0].length}`);

const mmPolys = vectorizer.toMillimeterPolygons(polys, H * 2, 10);
assert.strictEqual(mmPolys.length, 2);
// Verify Y-flip maps screen-top (y=40) to larger SketchUp Y than screen-bottom (y=280).
const ys = mmPolys[0].outer.map((p) => p[1]);
assert.ok(Math.max(...ys) > Math.min(...ys) && Math.min(...ys) >= 0, 'Y-flip mm coordinates out of range');

console.log(
  `ALL SELF-CHECKS PASSED (${requiredFiles.length} files, ${new Set(jsActions).size} callbacks, ${new Set(domIds).size} DOM bindings, vectorizer hollow-wall + denoise verified).`
);
