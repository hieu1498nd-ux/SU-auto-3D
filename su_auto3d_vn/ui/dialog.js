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

  var MAX_WORK_DIM = 1400;
  var MAX_SRC_DIM = 2400;

  var state = {
    activeTab: 'cad',
    scope: 'selection',
    modelTitle: '',
    unitLabel: 'mm',
    totalEdges: 0,
    totalFaces: 0,
    layers: [],
    building: false,
    canUndo: false,
    previewMode: typeof window.sketchup === 'undefined',
    raster: {
      loaded: false,
      kind: 'image',
      fileName: '',
      sourcePath: '',
      imagePath: '',
      pageIndex: 0,
      pageCount: 1,
      pdfWidthMm: null,
      pdfHeightMm: null,
      img: null,
      origW: 0,
      origH: 0,
      workW: 0,
      workH: 0,
      workRgba: null,
      mmPerPx: 10,
      calibrating: false,
      calPoints: [],
      lastDistPx: 0,
      polygons: []
    }
  };

  var els = {
    modelMeta: document.getElementById('model-meta'),
    tabCad: document.getElementById('tab-cad'),
    tabRaster: document.getElementById('tab-raster'),
    panelCad: document.getElementById('panel-cad'),
    panelRaster: document.getElementById('panel-raster'),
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
    btnOpenRaster: document.getElementById('btn-open-raster'),
    rasterFileFallback: document.getElementById('raster-file-fallback'),
    rasterFileMeta: document.getElementById('raster-file-meta'),
    pdfPager: document.getElementById('pdf-pager'),
    btnPdfPrev: document.getElementById('btn-pdf-prev'),
    btnPdfNext: document.getElementById('btn-pdf-next'),
    pdfPageLabel: document.getElementById('pdf-page-label'),
    pdfScalePresets: document.getElementById('pdf-scale-presets'),
    rasterEmpty: document.getElementById('raster-empty'),
    rasterStage: document.getElementById('raster-stage'),
    rasterCanvas: document.getElementById('raster-canvas'),
    rasterStats: document.getElementById('raster-stats'),
    btnCalibrate: document.getElementById('btn-calibrate'),
    rasterKnownMm: document.getElementById('raster-known-mm'),
    rasterMmPerPx: document.getElementById('raster-mm-per-px'),
    rasterMode: document.getElementById('raster-mode'),
    rasterThreshold: document.getElementById('raster-threshold'),
    rasterThresholdVal: document.getElementById('raster-threshold-val'),
    rasterDenoiseLabel: document.getElementById('raster-denoise-label'),
    rasterDenoise: document.getElementById('raster-denoise'),
    rasterDenoiseVal: document.getElementById('raster-denoise-val'),
    rasterHeight: document.getElementById('raster-height'),
    rasterZ0: document.getElementById('raster-z0'),
    rasterOrtho: document.getElementById('raster-ortho'),
    rasterPlaceRef: document.getElementById('raster-place-ref'),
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
      return 'ok';
    }
    if (window.sketchup) {
      return 'stale_ruby';
    }
    return 'no_sketchup';
  }

  function showBridgeError(status, fallbackMsg) {
    if (status === 'stale_ruby') {
      showFeedback(
        'error',
        'Plugin vừa được cập nhật khi SketchUp đang mở nên chưa nạp bản mới. Hãy đóng hoàn toàn SketchUp 2022 Pro rồi mở lại.'
      );
      return;
    }
    showFeedback('warn', fallbackMsg);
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

  function switchTab(tab) {
    state.activeTab = tab;
    var isCad = tab === 'cad';
    els.tabCad.classList.toggle('is-active', isCad);
    els.tabRaster.classList.toggle('is-active', !isCad);
    els.tabCad.setAttribute('aria-selected', String(isCad));
    els.tabRaster.setAttribute('aria-selected', String(!isCad));
    els.panelCad.hidden = !isCad;
    els.panelRaster.hidden = isCad;
    showFeedback(null, '');
    updateHeaderAndButtons();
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

    if (state.activeTab === 'cad') {
      els.btnBuild.disabled = state.building || activeCount === 0;
      els.btnBuild.textContent = state.building ? 'Đang dựng khối 3D...' : 'Dựng khối 3D';
    } else {
      var hasPolys = state.raster.loaded && state.raster.polygons.length > 0;
      els.btnBuild.disabled = state.building || !hasPolys;
      els.btnBuild.textContent = state.building ? 'Đang dựng 3D từ ảnh...' : 'Dựng 3D từ ảnh / PDF';
    }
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

  function collectCadPayload() {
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

  function setCalibrationMode(active) {
    state.raster.calibrating = active;
    state.raster.calPoints = [];
    els.btnCalibrate.classList.toggle('is-active-tool', active);
    els.btnCalibrate.textContent = active ? 'Đang chọn 2 điểm...' : 'Đo 2 điểm đặt tỉ lệ';
    els.rasterCanvas.classList.toggle('is-calibrating', active);
    drawRasterPreview();
    updateRasterStats();
  }

  function syncRasterSliderForMode() {
    var mode = els.rasterMode.value;
    if (mode === 'cad_outline') {
      els.rasterDenoiseLabel.textContent = 'Bề rộng tường đôi tối đa';
      els.rasterDenoise.min = '4';
      els.rasterDenoise.max = '28';
      els.rasterDenoise.value = '16';
      els.rasterDenoiseVal.textContent = '16 px';
    } else if (mode === 'single_line') {
      els.rasterDenoiseLabel.textContent = 'Độ dày tạo nét tường';
      els.rasterDenoise.min = '1';
      els.rasterDenoise.max = '6';
      els.rasterDenoise.value = '2';
      els.rasterDenoiseVal.textContent = '2 px';
    } else {
      els.rasterDenoiseLabel.textContent = 'Khử chữ và nét mảnh';
      els.rasterDenoise.min = '0';
      els.rasterDenoise.max = '5';
      els.rasterDenoise.value = '2';
      els.rasterDenoiseVal.textContent = '2 px';
    }
  }

  function analyzeRaster() {
    var r = state.raster;
    if (!r.loaded || !r.workRgba || !window.Auto3DVectorizer) return;

    var mode = els.rasterMode.value || 'cad_outline';
    var threshold = Number(els.rasterThreshold.value) || 205;
    var sliderVal = Number(els.rasterDenoise.value) || 0;
    var ortho = els.rasterOrtho.checked;
    var scaleToOrig = r.origW / r.workW;

    r.polygons = window.Auto3DVectorizer.extractWallPolygons(r.workRgba, r.workW, r.workH, {
      mode: mode,
      threshold: threshold,
      denoiseRadius: sliderVal,
      maxWallPx: sliderVal,
      minAreaPx: 25,
      simplifyEps: 1.8,
      orthoSnap: ortho,
      scaleToOrig: scaleToOrig
    });

    drawRasterPreview();
    updateRasterStats();
    updateHeaderAndButtons();
  }

  function drawRasterPreview() {
    var r = state.raster;
    if (!r.loaded || !r.img) return;

    var canvas = els.rasterCanvas;
    canvas.width = r.origW;
    canvas.height = r.origH;
    var ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, r.origW, r.origH);
    ctx.drawImage(r.img, 0, 0, r.origW, r.origH);

    // Draw detected wall polygons with holes using even-odd fill rule.
    if (r.polygons.length > 0) {
      ctx.save();
      ctx.fillStyle = 'rgba(179, 56, 37, 0.32)';
      ctx.strokeStyle = '#b33825';
      ctx.lineWidth = Math.max(1.5, r.origW / 450);

      for (var i = 0; i < r.polygons.length; i++) {
        var poly = r.polygons[i];
        ctx.beginPath();
        traceRingOnCtx(ctx, poly.outer);
        for (var h = 0; h < poly.holes.length; h++) {
          traceRingOnCtx(ctx, poly.holes[h]);
        }
        ctx.fill('evenodd');
        ctx.stroke();
      }
      ctx.restore();
    }

    // Draw calibration points/segment if active or freshly measured.
    if (r.calPoints.length > 0) {
      ctx.save();
      var markerR = Math.max(5, r.origW / 140);
      ctx.strokeStyle = '#1d5b96';
      ctx.fillStyle = '#1d5b96';
      ctx.lineWidth = Math.max(2, r.origW / 320);

      if (r.calPoints.length === 2) {
        ctx.beginPath();
        ctx.moveTo(r.calPoints[0][0], r.calPoints[0][1]);
        ctx.lineTo(r.calPoints[1][0], r.calPoints[1][1]);
        ctx.stroke();
      }
      for (var c = 0; c < r.calPoints.length; c++) {
        ctx.beginPath();
        ctx.arc(r.calPoints[c][0], r.calPoints[c][1], markerR, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function traceRingOnCtx(ctx, ring) {
    if (!ring || ring.length < 3) return;
    ctx.moveTo(ring[0][0], ring[0][1]);
    for (var i = 1; i < ring.length; i++) {
      ctx.lineTo(ring[i][0], ring[i][1]);
    }
    ctx.closePath();
  }

  function updateRasterStats() {
    var r = state.raster;
    if (!r.loaded) return;

    if (r.calibrating) {
      var stepText =
        r.calPoints.length === 0
          ? 'Nhấp điểm thứ 1 trên ảnh (đầu đoạn tường đã biết độ dài).'
          : 'Nhấp điểm thứ 2 trên ảnh để tính tỉ lệ thực.';
      els.rasterStats.textContent = stepText;
      return;
    }

    var holeCount = 0;
    for (var i = 0; i < r.polygons.length; i++) {
      holeCount += r.polygons[i].holes.length;
    }
    var wM = ((r.origW * r.mmPerPx) / 1000).toFixed(2);
    var hM = ((r.origH * r.mmPerPx) / 1000).toFixed(2);
    els.rasterStats.textContent =
      'Nhận diện: ' +
      r.polygons.length +
      ' khối tường (' +
      holeCount +
      ' khoảng trống) · Kích thước thực: ' +
      wM +
      ' × ' +
      hM +
      ' m';
  }

  function loadImageIntoRasterState(meta) {
    var img = new Image();
    img.onload = function () {
      var r = state.raster;
      r.loaded = true;
      r.kind = meta.kind || 'image';
      r.fileName = meta.file_name || 'ban_ve';
      r.sourcePath = meta.source_path || '';
      r.imagePath = meta.image_path || '';
      r.pageIndex = meta.page_index || 0;
      r.pageCount = meta.page_count || 1;
      r.pdfWidthMm = meta.pdf_width_mm || null;
      r.pdfHeightMm = meta.pdf_height_mm || null;
      r.img = img;
      r.origW = img.naturalWidth || img.width;
      r.origH = img.naturalHeight || img.height;
      r.lastDistPx = 0;

      // Use darkest-pixel min-pooling when downsampling so thin 1px CAD lines stay crisp black.
      var maxOrig = Math.max(r.origW, r.origH, 1);
      var srcScale = Math.min(1, MAX_SRC_DIM / maxOrig);
      var srcW = Math.max(1, Math.round(r.origW * srcScale));
      var srcH = Math.max(1, Math.round(r.origH * srcScale));
      var workScale = Math.min(1, MAX_WORK_DIM / maxOrig);
      r.workW = Math.max(1, Math.round(r.origW * workScale));
      r.workH = Math.max(1, Math.round(r.origH * workScale));

      var off = document.createElement('canvas');
      off.width = srcW;
      off.height = srcH;
      var octx = off.getContext('2d');
      octx.drawImage(img, 0, 0, srcW, srcH);
      var srcRgba = octx.getImageData(0, 0, srcW, srcH).data;

      if (srcW > r.workW || srcH > r.workH) {
        r.workRgba = window.Auto3DVectorizer.downsampleMinLuma(srcRgba, srcW, srcH, r.workW, r.workH);
      } else {
        r.workRgba = srcRgba;
      }

      // Default sensible scale: for architectural PDF use 1:100 paper scale; for image assume ~12 m width.
      if (r.pdfWidthMm && r.pdfWidthMm > 10) {
        r.mmPerPx = Math.round(((r.pdfWidthMm * 100) / r.origW) * 100) / 100;
      } else {
        r.mmPerPx = Math.round((12000 / Math.max(r.origW, 1)) * 100) / 100;
      }
      els.rasterMmPerPx.value = String(r.mmPerPx);

      els.rasterFileMeta.textContent = r.fileName + ' · ' + r.origW + '×' + r.origH + ' px';
      els.rasterEmpty.hidden = true;
      els.rasterStage.hidden = false;

      var isMultiPdf = r.kind === 'pdf' && r.pageCount > 1;
      els.pdfPager.hidden = !isMultiPdf;
      if (isMultiPdf) {
        els.pdfPageLabel.textContent = 'Trang ' + (r.pageIndex + 1) + ' / ' + r.pageCount;
        els.btnPdfPrev.disabled = r.pageIndex <= 0;
        els.btnPdfNext.disabled = r.pageIndex >= r.pageCount - 1;
      }

      els.pdfScalePresets.hidden = !(r.kind === 'pdf' && r.pdfWidthMm);
      setCalibrationMode(false);
      analyzeRaster();

      var notice =
        r.kind === 'pdf'
          ? 'Đã tải trang ' + (r.pageIndex + 1) + '/' + r.pageCount + ' từ PDF (tạm đặt tỉ lệ 1:100, bạn có thể đo 2 điểm để chỉnh chính xác).'
          : 'Đã tải ảnh "' + r.fileName + '". Hãy đo 2 điểm trên ảnh để đặt đúng kích thước thực trước khi dựng 3D.';
      showFeedback('ok', notice);
    };
    img.onerror = function () {
      showFeedback('error', 'Không hiển thị được dữ liệu ảnh. Hãy thử xuất lại file sang định dạng PNG hoặc JPG.');
    };
    img.src = meta.data_url;
  }

  function onRasterCanvasClick(e) {
    var r = state.raster;
    if (!r.loaded || !r.calibrating) return;

    var rect = els.rasterCanvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    // Account for object-fit: contain letterboxing inside canvas display box.
    var imgAspect = r.origW / r.origH;
    var boxAspect = rect.width / rect.height;
    var drawW = rect.width;
    var drawH = rect.height;
    var offsetX = 0;
    var offsetY = 0;

    if (imgAspect > boxAspect) {
      drawH = rect.width / imgAspect;
      offsetY = (rect.height - drawH) * 0.5;
    } else {
      drawW = rect.height * imgAspect;
      offsetX = (rect.width - drawW) * 0.5;
    }

    var localX = e.clientX - rect.left - offsetX;
    var localY = e.clientY - rect.top - offsetY;
    if (localX < 0 || localY < 0 || localX > drawW || localY > drawH) return;

    var px = (localX / drawW) * r.origW;
    var py = (localY / drawH) * r.origH;
    r.calPoints.push([px, py]);

    if (r.calPoints.length === 2) {
      var dx = r.calPoints[1][0] - r.calPoints[0][0];
      var dy = r.calPoints[1][1] - r.calPoints[0][1];
      var distPx = Math.sqrt(dx * dx + dy * dy);
      var knownMm = Number(els.rasterKnownMm.value) || 4000;

      if (distPx < 5) {
        showFeedback('warn', 'Hai điểm đo quá gần nhau. Hãy chọn 2 điểm cách xa nhau hơn để tỉ lệ chính xác.');
        r.calPoints = [];
        r.lastDistPx = 0;
      } else {
        r.lastDistPx = distPx;
        r.mmPerPx = Math.round((knownMm / distPx) * 1000) / 1000;
        els.rasterMmPerPx.value = String(r.mmPerPx);
        r.calibrating = false;
        els.btnCalibrate.classList.remove('is-active-tool');
        els.btnCalibrate.textContent = 'Đo 2 điểm đặt tỉ lệ';
        els.rasterCanvas.classList.remove('is-calibrating');
        showFeedback('ok', 'Đã đặt tỉ lệ ' + r.mmPerPx + ' mm/px từ đoạn đo ' + knownMm + ' mm (' + Math.round(distPx) + ' px). Nếu nhập sai số mm, chỉ cần sửa lại ô Đoạn đo (mm).');
      }
    }

    drawRasterPreview();
    updateRasterStats();
  }

  function collectRasterPayload() {
    var r = state.raster;
    var mmPolys = window.Auto3DVectorizer.toMillimeterPolygons(r.polygons, r.origH, r.mmPerPx);
    return {
      polygons: mmPolys,
      height_mm: Number(els.rasterHeight.value) || 3200,
      z0_mm: Number(els.rasterZ0.value) || 0,
      image_path: r.imagePath,
      image_width_mm: Math.round(r.origW * r.mmPerPx * 10) / 10,
      place_reference_image: els.rasterPlaceRef.checked,
      orient_faces: els.optOrient.checked,
      color_by_role: els.optColor.checked
    };
  }

  function wireEvents() {
    els.tabCad.addEventListener('click', function () {
      switchTab('cad');
    });
    els.tabRaster.addEventListener('click', function () {
      switchTab('raster');
    });

    els.btnImport.addEventListener('click', function () {
      showFeedback(null, '');
      var st = callSketchUp('import_cad');
      if (st !== 'ok') {
        showBridgeError(st, 'Chức năng nhập DWG/DXF chỉ chạy bên trong SketchUp 2022 Pro.');
      }
    });

    els.btnScanSel.addEventListener('click', function () {
      showFeedback(null, '');
      var st = callSketchUp('scan', 'selection');
      if (st !== 'ok') {
        showBridgeError(st, 'Đang xem giao diện ngoài SketchUp nên không thể quét vùng chọn thật.');
      }
    });

    els.btnScanAll.addEventListener('click', function () {
      showFeedback(null, '');
      var st = callSketchUp('scan', 'model');
      if (st !== 'ok') {
        showBridgeError(st, 'Đang xem giao diện ngoài SketchUp nên không thể quét model thật.');
      }
    });

    els.btnAutoRoles.addEventListener('click', function () {
      var st = callSketchUp('scan', state.scope);
      if (st !== 'ok') {
        showBridgeError(st, 'Chức năng nhận diện lại chỉ chạy khi kết nối SketchUp.');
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

    els.btnOpenRaster.addEventListener('click', function () {
      showFeedback(null, '');
      var st = callSketchUp('open_raster');
      if (st === 'stale_ruby') {
        showBridgeError(st, '');
      } else if (st === 'no_sketchup') {
        els.rasterFileFallback.click();
      }
    });

    els.rasterFileFallback.addEventListener('change', function (e) {
      var file = e.target.files && e.target.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        loadImageIntoRasterState({
          kind: 'image',
          file_name: file.name,
          source_path: '',
          image_path: '',
          page_index: 0,
          page_count: 1,
          data_url: reader.result
        });
      };
      reader.readAsDataURL(file);
    });

    els.btnPdfPrev.addEventListener('click', function () {
      if (state.raster.pageIndex <= 0) return;
      callSketchUp(
        'load_pdf_page',
        JSON.stringify({ source_path: state.raster.sourcePath, page_index: state.raster.pageIndex - 1 })
      );
    });

    els.btnPdfNext.addEventListener('click', function () {
      if (state.raster.pageIndex >= state.raster.pageCount - 1) return;
      callSketchUp(
        'load_pdf_page',
        JSON.stringify({ source_path: state.raster.sourcePath, page_index: state.raster.pageIndex + 1 })
      );
    });

    var pdfScaleBtns = document.querySelectorAll('[data-pdf-scale]');
    for (var s = 0; s < pdfScaleBtns.length; s++) {
      pdfScaleBtns[s].addEventListener('click', function (e) {
        var denom = Number(e.currentTarget.dataset.pdfScale);
        var r = state.raster;
        if (!r.loaded || !r.pdfWidthMm) return;
        r.mmPerPx = Math.round(((r.pdfWidthMm * denom) / r.origW) * 1000) / 1000;
        els.rasterMmPerPx.value = String(r.mmPerPx);
        updateRasterStats();
        showFeedback('ok', 'Đã đặt tỉ lệ bản vẽ PDF 1:' + denom + ' (' + r.mmPerPx + ' mm/px).');
      });
    }

    els.btnCalibrate.addEventListener('click', function () {
      if (!state.raster.loaded) return;
      setCalibrationMode(!state.raster.calibrating);
    });

    els.rasterCanvas.addEventListener('click', onRasterCanvasClick);

    els.rasterKnownMm.addEventListener('change', function () {
      var r = state.raster;
      var knownMm = Number(els.rasterKnownMm.value);
      if (r.loaded && r.lastDistPx >= 5 && Number.isFinite(knownMm) && knownMm > 0) {
        r.mmPerPx = Math.round((knownMm / r.lastDistPx) * 1000) / 1000;
        els.rasterMmPerPx.value = String(r.mmPerPx);
        updateRasterStats();
        showFeedback('ok', 'Đã cập nhật lại tỉ lệ ' + r.mmPerPx + ' mm/px theo đoạn đo ' + knownMm + ' mm.');
      }
    });

    els.rasterMmPerPx.addEventListener('change', function () {
      var val = Number(els.rasterMmPerPx.value);
      if (Number.isFinite(val) && val > 0) {
        state.raster.mmPerPx = val;
        updateRasterStats();
      } else {
        els.rasterMmPerPx.value = String(state.raster.mmPerPx);
      }
    });

    els.rasterMode.addEventListener('change', function () {
      syncRasterSliderForMode();
      analyzeRaster();
    });

    els.rasterThreshold.addEventListener('input', function () {
      els.rasterThresholdVal.textContent = els.rasterThreshold.value;
      analyzeRaster();
    });

    els.rasterDenoise.addEventListener('input', function () {
      els.rasterDenoiseVal.textContent = els.rasterDenoise.value + ' px';
      analyzeRaster();
    });

    els.rasterOrtho.addEventListener('change', analyzeRaster);

    els.btnBuild.addEventListener('click', function () {
      if (state.building) return;
      state.building = true;
      updateHeaderAndButtons();
      showFeedback(null, '');

      if (state.activeTab === 'cad') {
        var cadPayload = JSON.stringify(collectCadPayload());
        var stCad = callSketchUp('build_3d', cadPayload);
        if (stCad !== 'ok') {
          state.building = false;
          updateHeaderAndButtons();
          showBridgeError(stCad, 'Hãy cài plugin vào SketchUp 2022 Pro để chạy dựng khối 3D thật.');
        }
      } else {
        var rasterPayload = JSON.stringify(collectRasterPayload());
        var stRas = callSketchUp('build_from_raster', rasterPayload);
        if (stRas !== 'ok') {
          state.building = false;
          updateHeaderAndButtons();
          showBridgeError(stRas, 'Hãy cài plugin vào SketchUp 2022 Pro để dựng khối 3D từ ảnh/PDF.');
        }
      }
    });

    els.btnUndo.addEventListener('click', function () {
      var st = callSketchUp('undo_last');
      if (st !== 'ok') {
        showBridgeError(st, 'Hoàn tác chỉ hoạt động trong SketchUp.');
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

    onRasterLoaded: function (data) {
      if (!data || !data.ok) {
        showFeedback('error', (data && data.error) || 'Không tải được file PDF/Ảnh.');
        return;
      }
      loadImageIntoRasterState(data);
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
        res.groups_created + ' nhóm, ' +
        res.solids_extruded + ' khối 3D' +
        (res.gaps_closed > 0 ? ', đã nối ' + res.gaps_closed + ' khe hở' : '') +
        (res.ref_placed ? ', kèm ảnh nền 2D đúng tỉ lệ' : '') + '.';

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
    if (callSketchUp('ready') !== 'ok') {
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
