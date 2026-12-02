(function () {
  'use strict';

  var ROLE_OPTIONS = [
    { value: 'wall', label: 'Tường (nét đôi)' },
    { value: 'wall_line', label: 'Tường nét đơn' },
    { value: 'column', label: 'Cột / Trụ' },
    { value: 'floor', label: 'Sàn / Nền' },
    { value: 'door', label: 'Cửa đi' },
    { value: 'window', label: 'Cửa sổ' },
    { value: 'custom', label: 'Khối tùy chỉnh' },
    { value: 'ignore', label: 'Bỏ qua' }
  ];

  var ROLE_DEFAULTS = {
    wall: { height_mm: 3200, z0_mm: 0, thickness_mm: 0 },
    wall_line: { height_mm: 3200, z0_mm: 0, thickness_mm: 110 },
    column: { height_mm: 3200, z0_mm: 0, thickness_mm: 0 },
    floor: { height_mm: 150, z0_mm: -150, thickness_mm: 0 },
    door: { height_mm: 2200, z0_mm: 0, thickness_mm: 0 },
    window: { height_mm: 1400, z0_mm: 900, thickness_mm: 0 },
    custom: { height_mm: 1000, z0_mm: 0, thickness_mm: 0 },
    ignore: { height_mm: 0, z0_mm: 0, thickness_mm: 0 }
  };

  var state = {
    scope: 'selection',
    modelTitle: '',
    unitLabel: 'mm',
    totalEdges: 0,
    totalFaces: 0,
    layers: [],
    building: false,
    canUndo: false,
    previewMode: typeof window.sketchup === 'undefined'
  };

  var els = {
    modelMeta: document.getElementById('model-meta'),
    scopeReadout: document.getElementById('scope-readout'),
    sourceHint: document.getElementById('source-hint'),
    btnImport: document.getElementById('btn-import'),
    btnScanSel: document.getElementById('btn-scan-sel'),
    btnScanAll: document.getElementById('btn-scan-all'),
    btnAutoRoles: document.getElementById('btn-auto-roles'),
    chkAll: document.getElementById('chk-all'),
    layerEmpty: document.getElementById('layer-empty'),
    emptyTitle: document.getElementById('empty-title'),
    emptyDesc: document.getElementById('empty-desc'),
    tableWrap: document.getElementById('table-wrap'),
    tbody: document.getElementById('layer-tbody'),
    optFlatten: document.getElementById('opt-flatten'),
    optFilterVoids: document.getElementById('opt-filter-voids'),
    optOrient: document.getElementById('opt-orient'),
    optColor: document.getElementById('opt-color'),
    optCloseGaps: document.getElementById('opt-close-gaps'),
    optGapTol: document.getElementById('opt-gap-tol'),
    optWallThick: document.getElementById('opt-wall-thick'),
    feedback: document.getElementById('feedback-bar'),
    btnUndo: document.getElementById('btn-undo'),
    btnBuild: document.getElementById('btn-build')
  };

  function callSketchUp(action, arg) {
    if (window.sketchup && typeof window.sketchup[action] === 'function') {
      if (arg === undefined) {
        window.sketchup[action]();
      } else {
        window.sketchup[action](arg);
      }
      return true;
    }
    return false;
  }

  function showFeedback(kind, message) {
    if (!message) {
      els.feedback.hidden = true;
      els.feedback.textContent = '';
      els.feedback.className = 'feedback-bar';
      return;
    }
    els.feedback.hidden = false;
    els.feedback.textContent = message;
    els.feedback.className = 'feedback-bar is-' + kind;
  }

  function updateHeaderAndButtons() {
    var scopeText = state.scope === 'selection' ? 'Vùng chọn' : 'Toàn bộ model';
    if (state.previewMode) {
      els.modelMeta.textContent = 'Xem thử ngoài SketchUp · mm';
    } else {
      els.modelMeta.textContent = (state.modelTitle || 'SketchUp 2022') + ' · ' + state.unitLabel;
    }

    els.scopeReadout.textContent =
      scopeText + ': ' + state.totalEdges + ' nét · ' + state.layers.length + ' Tag';

    var activeCount = 0;
    for (var i = 0; i < state.layers.length; i++) {
      if (state.layers[i].enabled && state.layers[i].role !== 'ignore') {
        activeCount++;
      }
    }

    els.chkAll.checked = state.layers.length > 0 && activeCount === state.layers.length;
    els.chkAll.indeterminate = activeCount > 0 && activeCount < state.layers.length;

    els.btnBuild.disabled = state.building || activeCount === 0;
    els.btnBuild.textContent = state.building ? 'Đang dựng khối 3D...' : 'Dựng khối 3D';
    els.btnUndo.disabled = state.building || !state.canUndo;
  }

  function renderTable() {
    els.tbody.innerHTML = '';

    if (!state.layers.length) {
      els.tableWrap.hidden = true;
      els.layerEmpty.hidden = false;
      updateHeaderAndButtons();
      return;
    }

    els.tableWrap.hidden = false;
    els.layerEmpty.hidden = true;

    for (var i = 0; i < state.layers.length; i++) {
      var layer = state.layers[i];
      var tr = document.createElement('tr');
      var isIgnored = !layer.enabled || layer.role === 'ignore';
      if (isIgnored) {
        tr.className = 'is-ignored';
      }

      var tdCheck = document.createElement('td');
      tdCheck.className = 'col-check';
      var chk = document.createElement('input');
      chk.type = 'checkbox';
      chk.checked = !isIgnored;
      chk.setAttribute('aria-label', 'Chọn Tag ' + layer.label);
      chk.dataset.index = String(i);
      chk.addEventListener('change', onToggleRow);
      tdCheck.appendChild(chk);

      var tdName = document.createElement('td');
      var nameSpan = document.createElement('span');
      nameSpan.className = 'tag-name';
      nameSpan.textContent = layer.label;
      var metaSpan = document.createElement('span');
      metaSpan.className = 'tag-meta';
      metaSpan.textContent = layer.edges + ' nét' + (layer.faces > 0 ? ' · ' + layer.faces + ' mặt' : '');
      if (layer.has_z_offset) {
        var zFlag = document.createElement('span');
        zFlag.className = 'tag-z-flag';
        zFlag.textContent = ' · lệch Z';
        metaSpan.appendChild(zFlag);
      }
      tdName.appendChild(nameSpan);
      tdName.appendChild(metaSpan);

      var tdRole = document.createElement('td');
      var sel = document.createElement('select');
      sel.className = 'role-select';
      sel.setAttribute('aria-label', 'Loại khối cho Tag ' + layer.label);
      sel.dataset.index = String(i);
      for (var r = 0; r < ROLE_OPTIONS.length; r++) {
        var opt = document.createElement('option');
        opt.value = ROLE_OPTIONS[r].value;
        opt.textContent = ROLE_OPTIONS[r].label;
        if (ROLE_OPTIONS[r].value === layer.role) {
          opt.selected = true;
        }
        sel.appendChild(opt);
      }
      sel.addEventListener('change', onRoleChange);
      tdRole.appendChild(sel);

      if (layer.role === 'wall_line' && !isIgnored) {
        var thickWrap = document.createElement('div');
        thickWrap.className = 'thick-inline';
        var thickLbl = document.createElement('label');
        var thickId = 'thick-' + i;
        thickLbl.htmlFor = thickId;
        thickLbl.textContent = 'Dày (mm)';
        var inpT = document.createElement('input');
        inpT.id = thickId;
        inpT.type = 'number';
        inpT.className = 'num-input';
        inpT.min = '20';
        inpT.max = '1000';
        inpT.step = '10';
        inpT.value = String(layer.thickness_mm || Number(els.optWallThick.value) || 110);
        inpT.dataset.index = String(i);
        inpT.dataset.field = 'thickness_mm';
        inpT.addEventListener('change', onNumberChange);
        thickWrap.appendChild(thickLbl);
        thickWrap.appendChild(inpT);
        tdRole.appendChild(thickWrap);
      }

      var tdHeight = document.createElement('td');
      tdHeight.className = 'col-num';
      var inpH = document.createElement('input');
      inpH.type = 'number';
      inpH.className = 'num-input';
      inpH.step = '50';
      inpH.value = String(layer.height_mm);
      inpH.disabled = isIgnored;
      inpH.setAttribute('aria-label', 'Chiều cao mm cho Tag ' + layer.label);
      inpH.dataset.index = String(i);
      inpH.dataset.field = 'height_mm';
      inpH.addEventListener('change', onNumberChange);
      tdHeight.appendChild(inpH);

      var tdZ0 = document.createElement('td');
      tdZ0.className = 'col-num';
      var inpZ = document.createElement('input');
      inpZ.type = 'number';
      inpZ.className = 'num-input';
      inpZ.step = '50';
      inpZ.value = String(layer.z0_mm);
      inpZ.disabled = isIgnored;
      inpZ.setAttribute('aria-label', 'Cao độ đáy Z0 mm cho Tag ' + layer.label);
      inpZ.dataset.index = String(i);
      inpZ.dataset.field = 'z0_mm';
      inpZ.addEventListener('change', onNumberChange);
      tdZ0.appendChild(inpZ);

      tr.appendChild(tdCheck);
      tr.appendChild(tdName);
      tr.appendChild(tdRole);
      tr.appendChild(tdHeight);
      tr.appendChild(tdZ0);
      els.tbody.appendChild(tr);
    }

    updateHeaderAndButtons();
  }

  function onToggleRow(e) {
    var idx = Number(e.target.dataset.index);
    var layer = state.layers[idx];
    if (!layer) return;

    layer.enabled = e.target.checked;
    if (layer.enabled && layer.role === 'ignore') {
      layer.role = 'custom';
      layer.height_mm = ROLE_DEFAULTS.custom.height_mm;
      layer.z0_mm = ROLE_DEFAULTS.custom.z0_mm;
    }
    renderTable();
  }

  function onRoleChange(e) {
    var idx = Number(e.target.dataset.index);
    var layer = state.layers[idx];
    if (!layer) return;

    var newRole = e.target.value;
    layer.role = newRole;
    layer.enabled = newRole !== 'ignore';
    var defs = ROLE_DEFAULTS[newRole] || ROLE_DEFAULTS.custom;
    layer.height_mm = defs.height_mm;
    layer.z0_mm = defs.z0_mm;
    layer.thickness_mm = defs.thickness_mm;
    renderTable();
  }

  function onNumberChange(e) {
    var idx = Number(e.target.dataset.index);
    var field = e.target.dataset.field;
    var layer = state.layers[idx];
    if (!layer) return;

    var parsed = Number(e.target.value);
    if (!Number.isFinite(parsed)) {
      e.target.value = String(layer[field]);
      return;
    }
    layer[field] = parsed;
  }

  function applyHeightPreset(heightMm) {
    for (var i = 0; i < state.layers.length; i++) {
      var l = state.layers[i];
      if (l.role === 'wall' || l.role === 'wall_line' || l.role === 'column') {
        l.height_mm = heightMm;
      }
    }
    renderTable();
    showFeedback('ok', 'Đã đặt chiều cao tường và cột về ' + heightMm + ' mm.');
  }

  function collectPayload() {
    return {
      scope: state.scope,
      layers: state.layers.map(function (l) {
        return {
          id: l.id,
          label: l.label,
          enabled: l.enabled,
          role: l.role,
          height_mm: Number(l.height_mm) || 0,
          z0_mm: Number(l.z0_mm) || 0,
          thickness_mm: Number(l.thickness_mm) || 0
        };
      }),
      options: {
        flatten_z: els.optFlatten.checked,
        filter_wall_voids: els.optFilterVoids.checked,
        orient_faces: els.optOrient.checked,
        color_by_role: els.optColor.checked,
        close_gaps: els.optCloseGaps.checked,
        gap_tol_mm: Number(els.optGapTol.value) || 0,
        default_wall_thickness_mm: Number(els.optWallThick.value) || 110
      }
    };
  }

  function wireEvents() {
    els.btnImport.addEventListener('click', function () {
      showFeedback(null, '');
      if (!callSketchUp('import_cad')) {
        showFeedback('warn', 'Chức năng nhập DWG/DXF chỉ chạy bên trong SketchUp 2022 Pro.');
      }
    });

    els.btnScanSel.addEventListener('click', function () {
      showFeedback(null, '');
      if (!callSketchUp('scan', 'selection')) {
        showFeedback('warn', 'Đang xem giao diện ngoài SketchUp nên không thể quét vùng chọn thật.');
      }
    });

    els.btnScanAll.addEventListener('click', function () {
      showFeedback(null, '');
      if (!callSketchUp('scan', 'model')) {
        showFeedback('warn', 'Đang xem giao diện ngoài SketchUp nên không thể quét model thật.');
      }
    });

    els.btnAutoRoles.addEventListener('click', function () {
      if (!callSketchUp('scan', state.scope)) {
        showFeedback('warn', 'Chức năng nhận diện lại chỉ chạy khi kết nối SketchUp.');
      }
    });

    els.chkAll.addEventListener('change', function () {
      var checked = els.chkAll.checked;
      for (var i = 0; i < state.layers.length; i++) {
        state.layers[i].enabled = checked;
        if (checked && state.layers[i].role === 'ignore') {
          state.layers[i].role = 'custom';
          state.layers[i].height_mm = ROLE_DEFAULTS.custom.height_mm;
        }
      }
      renderTable();
    });

    els.optCloseGaps.addEventListener('change', function () {
      els.optGapTol.disabled = !els.optCloseGaps.checked;
    });

    var presetBtns = document.querySelectorAll('[data-preset]');
    for (var i = 0; i < presetBtns.length; i++) {
      presetBtns[i].addEventListener('click', function (e) {
        applyHeightPreset(Number(e.currentTarget.dataset.preset));
      });
    }

    els.btnBuild.addEventListener('click', function () {
      if (state.building) return;
      state.building = true;
      updateHeaderAndButtons();
      showFeedback(null, '');

      var payload = JSON.stringify(collectPayload());
      if (!callSketchUp('build_3d', payload)) {
        state.building = false;
        updateHeaderAndButtons();
        showFeedback('warn', 'Hãy cài plugin vào SketchUp 2022 Pro để chạy dựng khối 3D thật.');
      }
    });

    els.btnUndo.addEventListener('click', function () {
      if (!callSketchUp('undo_last')) {
        showFeedback('warn', 'Hoàn tác chỉ hoạt động trong SketchUp.');
      }
    });
  }

  window.Auto3D = {
    onScanResult: function (data) {
      state.building = false;
      if (!data || !data.ok) {
        state.layers = [];
        state.totalEdges = 0;
        state.totalFaces = 0;
        els.emptyTitle.textContent = 'Không quét được bản vẽ 2D';
        els.emptyDesc.textContent = (data && data.error) || 'Hãy mở một file SketchUp trước khi quét.';
        renderTable();
        showFeedback('error', (data && data.error) || 'Không quét được bản vẽ.');
        return;
      }

      state.scope = data.scope_used || 'selection';
      state.modelTitle = data.model_title || '';
      state.unitLabel = data.unit_label || 'mm';
      state.totalEdges = data.total_edges || 0;
      state.totalFaces = data.total_faces || 0;
      state.layers = Array.isArray(data.layers) ? data.layers : [];

      if (state.layers.length === 0) {
        els.emptyTitle.textContent =
          state.scope === 'selection' ? 'Vùng chọn chưa có nét 2D' : 'Model chưa có nét 2D nào';
        els.emptyDesc.textContent =
          'Chọn mặt bằng 2D trên khung nhìn hoặc bấm Nhập file DWG / DXF để đưa bản vẽ CAD vào.';
      }

      renderTable();

      if (data.notice) {
        showFeedback('ok', data.notice);
      } else if (state.layers.some(function (l) { return l.has_z_offset; })) {
        showFeedback('warn', 'Phát hiện nét CAD bị lệch cao độ Z. Plugin đã bật sẵn tùy chọn ép phẳng về Z = 0.');
      }
    },

    onBuildResult: function (res) {
      state.building = false;
      if (!res || !res.ok) {
        updateHeaderAndButtons();
        showFeedback('error', (res && res.error) || 'Dựng khối 3D không thành công.');
        return;
      }

      state.canUndo = true;
      updateHeaderAndButtons();

      var msg =
        'Đã tạo nhóm "' + res.group_name + '": ' +
        res.groups_created + ' nhóm Tag, ' +
        res.solids_extruded + ' khối 3D' +
        (res.gaps_closed > 0 ? ', đã nối ' + res.gaps_closed + ' khe hở' : '') + '.';

      if (res.warnings && res.warnings.length > 0) {
        msg += ' Lưu ý: ' + res.warnings.join(' ');
        showFeedback('warn', msg);
      } else {
        showFeedback('ok', msg);
      }
    },

    onActionFeedback: function (res) {
      state.building = false;
      updateHeaderAndButtons();
      if (!res) return;
      if (res.ok) {
        showFeedback('ok', res.notice || 'Đã thực hiện xong.');
      } else {
        showFeedback('error', res.error || 'Thao tác chưa hoàn tất.');
      }
    }
  };

  function boot() {
    wireEvents();
    if (!callSketchUp('ready')) {
      // Explicit preview state only when opened standalone outside SketchUp.
      window.Auto3D.onScanResult({
        ok: true,
        scope_used: 'selection',
        model_title: 'Xem thử giao diện (dữ liệu mẫu)',
        unit_label: 'mm',
        total_edges: 184,
        total_faces: 0,
        layers: [
          { id: 'A-TUONG', label: 'A-TUONG', edges: 96, faces: 0, enabled: true, role: 'wall', height_mm: 3200, z0_mm: 0, thickness_mm: 0, has_z_offset: true },
          { id: 'A-COT', label: 'A-COT', edges: 24, faces: 0, enabled: true, role: 'column', height_mm: 3200, z0_mm: 0, thickness_mm: 0, has_z_offset: false },
          { id: 'A-CUASO', label: 'A-CUASO', edges: 16, faces: 0, enabled: true, role: 'window', height_mm: 1400, z0_mm: 900, thickness_mm: 0, has_z_offset: false },
          { id: 'A-DIM', label: 'A-DIM', edges: 48, faces: 0, enabled: false, role: 'ignore', height_mm: 0, z0_mm: 0, thickness_mm: 0, has_z_offset: false }
        ]
      });
      els.sourceHint.textContent =
        'Đang mở ngoài SketchUp (dữ liệu mẫu để xem bố cục). Khi chạy trong SketchUp 2022 Pro sẽ đọc trực tiếp Tag thật.';
    }
  }

  boot();
})();
