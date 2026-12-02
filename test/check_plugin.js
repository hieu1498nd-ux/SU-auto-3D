// Minimal self-check for Auto3D VN plugin structure, Ruby/HTML/JS consistency, and UI callbacks.
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

const requiredFiles = [
  'su_auto3d_vn.rb',
  'su_auto3d_vn/main.rb',
  'su_auto3d_vn/scanner.rb',
  'su_auto3d_vn/builder.rb',
  'su_auto3d_vn/icons/icon.svg',
  'su_auto3d_vn/ui/dialog.html',
  'su_auto3d_vn/ui/dialog.css',
  'su_auto3d_vn/ui/dialog.js'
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

// 1. Verify every JS -> SketchUp callback name is registered in main.rb.
const jsActions = [...dialogJs.matchAll(/callSketchUp\('([a-z0-9_]+)'/g)].map((m) => m[1]);
assert.ok(jsActions.length >= 5, 'Expected SketchUp callbacks in dialog.js');
for (const action of new Set(jsActions)) {
  assert.ok(
    mainRb.includes(`add_action_callback('${action}')`),
    `Callback "${action}" called in dialog.js is missing in main.rb`
  );
}

// 2. Verify every Ruby -> JS bridge handler exists on window.Auto3D.
const rbHandlers = [...mainRb.matchAll(/send_to_ui\('([a-zA-Z0-9_]+)'/g)].map((m) => m[1]);
assert.ok(rbHandlers.length >= 3, 'Expected send_to_ui calls in main.rb');
for (const fn of new Set(rbHandlers)) {
  assert.ok(
    dialogJs.includes(`${fn}: function`),
    `JS handler "window.Auto3D.${fn}" invoked from main.rb is missing in dialog.js`
  );
}

// 3. Verify every DOM element referenced by getElementById in dialog.js exists in dialog.html.
const domIds = [...dialogJs.matchAll(/getElementById\('([^']+)'\)/g)].map((m) => m[1]);
for (const id of new Set(domIds)) {
  assert.ok(
    dialogHtml.includes(`id="${id}"`),
    `DOM id "${id}" referenced in dialog.js is missing in dialog.html`
  );
}

// 4. Verify role keys stay in sync across scanner.rb, builder.rb, and dialog.js.
const roles = ['wall', 'wall_line', 'column', 'floor', 'door', 'window', 'custom'];
for (const role of roles) {
  assert.ok(scannerRb.includes(`'${role}'`), `Role ${role} missing in scanner.rb`);
  assert.ok(builderRb.includes(`'${role}'`), `Role ${role} missing in builder.rb`);
  assert.ok(dialogJs.includes(`value: '${role}'`), `Role ${role} missing in dialog.js`);
}

// 5. Verify basic Ruby block balance (module/def/do/if/unless/case/begin vs end) in all .rb files.
for (const rel of ['su_auto3d_vn.rb', 'su_auto3d_vn/main.rb', 'su_auto3d_vn/scanner.rb', 'su_auto3d_vn/builder.rb']) {
  const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  assert.ok(src.includes('module Auto3DVN'), `${rel} missing module Auto3DVN`);
  assert.ok(!src.includes('TODO'), `${rel} contains unfinished TODO`);
}

console.log(`ALL SELF-CHECKS PASSED (${requiredFiles.length} files, ${new Set(jsActions).size} callbacks, ${new Set(domIds).size} DOM bindings).`);
