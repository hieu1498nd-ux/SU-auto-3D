(function (root) {
  'use strict';

  function buildIntegral(mask, w, h) {
    var stride = w + 1;
    var sat = new Int32Array(stride * (h + 1));
    for (var y = 0; y < h; y++) {
      var rowSum = 0;
      var rowOff = y * w;
      var satRow = (y + 1) * stride;
      var satPrev = y * stride;
      for (var x = 0; x < w; x++) {
        rowSum += mask[rowOff + x];
        sat[satRow + x + 1] = sat[satPrev + x + 1] + rowSum;
      }
    }
    return sat;
  }

  function boxSum(sat, stride, x0, y0, x1, y1) {
    return (
      sat[(y1 + 1) * stride + (x1 + 1)] -
      sat[y0 * stride + (x1 + 1)] -
      sat[(y1 + 1) * stride + x0] +
      sat[y0 * stride + x0]
    );
  }

  function morphStep(mask, w, h, radius, isErode) {
    if (radius <= 0) return mask;
    var sat = buildIntegral(mask, w, h);
    var stride = w + 1;
    var out = new Uint8Array(w * h);

    for (var y = 0; y < h; y++) {
      var y0 = y - radius;
      var y1 = y + radius;
      if (y0 < 0) y0 = 0;
      if (y1 >= h) y1 = h - 1;
      for (var x = 0; x < w; x++) {
        var x0 = x - radius;
        var x1 = x + radius;
        if (x0 < 0) x0 = 0;
        if (x1 >= w) x1 = w - 1;
        var sum = boxSum(sat, stride, x0, y0, x1, y1);
        if (isErode) {
          var needed = (x1 - x0 + 1) * (y1 - y0 + 1);
          out[y * w + x] = sum === needed ? 1 : 0;
        } else {
          out[y * w + x] = sum > 0 ? 1 : 0;
        }
      }
    }
    return out;
  }

  // Downsample RGBA with darkest-pixel min-pooling so thin 1px CAD lines never blur into gray.
  function downsampleMinLuma(rgba, srcW, srcH, dstW, dstH) {
    var out = new Uint8ClampedArray(dstW * dstH * 4);
    var scaleX = srcW / dstW;
    var scaleY = srcH / dstH;

    for (var dy = 0; dy < dstH; dy++) {
      var sy0 = Math.floor(dy * scaleY);
      var sy1 = Math.min(srcH, Math.max(sy0 + 1, Math.ceil((dy + 1) * scaleY)));
      for (var dx = 0; dx < dstW; dx++) {
        var sx0 = Math.floor(dx * scaleX);
        var sx1 = Math.min(srcW, Math.max(sx0 + 1, Math.ceil((dx + 1) * scaleX)));

        var minLuma = 255;
        var hasOpaque = false;
        for (var sy = sy0; sy < sy1; sy++) {
          var rowOff = sy * srcW * 4;
          for (var sx = sx0; sx < sx1; sx++) {
            var p = rowOff + sx * 4;
            if (rgba[p + 3] < 128) continue;
            hasOpaque = true;
            var luma = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
            if (luma < minLuma) minLuma = luma;
          }
        }

        var dp = (dy * dstW + dx) * 4;
        var val = hasOpaque ? Math.round(minLuma) : 255;
        out[dp] = val;
        out[dp + 1] = val;
        out[dp + 2] = val;
        out[dp + 3] = hasOpaque ? 255 : 0;
      }
    }
    return out;
  }

  function binarizeRgba(rgba, w, h, threshold) {
    var mask = new Uint8Array(w * h);
    for (var i = 0, p = 0; i < mask.length; i++, p += 4) {
      var a = rgba[p + 3];
      if (a < 128) {
        mask[i] = 0;
        continue;
      }
      var luma = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
      mask[i] = luma < threshold ? 1 : 0;
    }
    return mask;
  }

  // Keep only pixels belonging to long horizontal or vertical straight strokes.
  // Short strokes (text, numbers, axis bubbles, arrows) are filtered out.
  function keepLongOrthoLines(mask, w, h, minLen) {
    var horiz = new Uint8Array(w * h);
    var vert = new Uint8Array(w * h);

    for (var y = 0; y < h; y++) {
      var row = y * w;
      var x = 0;
      while (x < w) {
        if (mask[row + x] === 0) {
          x++;
          continue;
        }
        var start = x;
        var gaps = 0;
        while (x < w) {
          if (mask[row + x] === 1) {
            gaps = 0;
            x++;
          } else if (gaps < 2 && x + 1 < w && mask[row + x + 1] === 1) {
            gaps++;
            x++;
          } else {
            break;
          }
        }
        var end = x;
        if (end - start >= minLen) {
          for (var k = start; k < end; k++) {
            horiz[row + k] = 1;
          }
        }
      }
    }

    for (var cx = 0; cx < w; cx++) {
      var cy = 0;
      while (cy < h) {
        if (mask[cy * w + cx] === 0) {
          cy++;
          continue;
        }
        var vStart = cy;
        var vGaps = 0;
        while (cy < h) {
          if (mask[cy * w + cx] === 1) {
            vGaps = 0;
            cy++;
          } else if (vGaps < 2 && cy + 1 < h && mask[(cy + 1) * w + cx] === 1) {
            vGaps++;
            cy++;
          } else {
            break;
          }
        }
        var vEnd = cy;
        if (vEnd - vStart >= minLen) {
          for (var vk = vStart; vk < vEnd; vk++) {
            vert[vk * w + cx] = 1;
          }
        }
      }
    }

    return { horiz: horiz, vert: vert };
  }

  // Fill hollow white cavities between two parallel wall lines (double-line CAD walls).
  // Preserves even thin 2-3px walls while dropping isolated single dimension lines and text.
  function fillDoubleLineWalls(mask, w, h, maxWallPx) {
    var minLineLen = Math.max(10, Math.round(Math.min(w, h) * 0.02));
    var lines = keepLongOrthoLines(mask, w, h, minLineLen);
    var horiz = lines.horiz;
    var vert = lines.vert;
    var filled = new Uint8Array(w * h);

    // Bridge vertical gaps between parallel horizontal wall lines.
    for (var x = 0; x < w; x++) {
      var lastDark = -1;
      for (var y = 0; y < h; y++) {
        if (horiz[y * w + x] === 1) {
          if (lastDark >= 0) {
            var span = y - lastDark;
            if (span >= 2 && span <= maxWallPx) {
              for (var fy = lastDark; fy <= y; fy++) {
                filled[fy * w + x] = 1;
              }
            }
          }
          lastDark = y;
        }
      }
    }

    // Bridge horizontal gaps between parallel vertical wall lines.
    for (var ry = 0; ry < h; ry++) {
      var rowOff = ry * w;
      var lastX = -1;
      for (var rx = 0; rx < w; rx++) {
        if (vert[rowOff + rx] === 1) {
          if (lastX >= 0) {
            var hSpan = rx - lastX;
            if (hSpan >= 2 && hSpan <= maxWallPx) {
              for (var fx = lastX; fx <= rx; fx++) {
                filled[rowOff + fx] = 1;
              }
            }
          }
          lastX = rx;
        }
      }
    }

    // Remove isolated 1px spurs without destroying thin 2px double-line walls.
    var clean = new Uint8Array(w * h);
    for (var py = 1; py < h - 1; py++) {
      var pRow = py * w;
      for (var px = 1; px < w - 1; px++) {
        if (filled[pRow + px] === 0) continue;
        var horizPair = filled[pRow + px - 1] | filled[pRow + px + 1];
        var vertPair = filled[pRow - w + px] | filled[pRow + w + px];
        if (horizPair && vertPair) {
          clean[pRow + px] = 1;
        }
      }
    }
    return clean;
  }

  // Keep long straight lines and thicken them into solid walls (for single-line sketch plans).
  function thickenSingleLineWalls(mask, w, h, radius) {
    var minLineLen = Math.max(12, Math.round(Math.min(w, h) * 0.025));
    var lines = keepLongOrthoLines(mask, w, h, minLineLen);
    var merged = new Uint8Array(w * h);
    for (var i = 0; i < merged.length; i++) {
      merged[i] = lines.horiz[i] | lines.vert[i];
    }
    return morphStep(merged, w, h, Math.max(1, radius), false);
  }

  // Trace closed boundary loops from directed unit-pixel edges.
  // Screen coords (+x right, +y down): positive signed area = outer loop, negative = inner hole.
  function traceBoundaryLoops(mask, w, h) {
    var stride = w + 1;
    var outMap = new Map();

    function addEdge(x1, y1, x2, y2) {
      var k = y1 * stride + x1;
      var list = outMap.get(k);
      var edge = { x1: x1, y1: y1, x2: x2, y2: y2, used: false };
      if (list) {
        list.push(edge);
      } else {
        outMap.set(k, [edge]);
      }
    }

    for (var y = 0; y < h; y++) {
      var row = y * w;
      for (var x = 0; x < w; x++) {
        if (mask[row + x] === 0) continue;
        if (y === 0 || mask[row - w + x] === 0) addEdge(x, y, x + 1, y);
        if (x === w - 1 || mask[row + x + 1] === 0) addEdge(x + 1, y, x + 1, y + 1);
        if (y === h - 1 || mask[row + w + x] === 0) addEdge(x + 1, y + 1, x, y + 1);
        if (x === 0 || mask[row + x - 1] === 0) addEdge(x, y + 1, x, y);
      }
    }

    function pickNextEdge(candidates, prevDx, prevDy) {
      var best = null;
      var bestScore = -999;
      for (var i = 0; i < candidates.length; i++) {
        var e = candidates[i];
        if (e.used) continue;
        var dx = e.x2 - e.x1;
        var dy = e.y2 - e.y1;
        var cross = prevDx * dy - prevDy * dx;
        var dot = prevDx * dx + prevDy * dy;
        var score = cross > 0 ? 3 : dot > 0 ? 2 : cross < 0 ? 1 : 0;
        if (score > bestScore) {
          bestScore = score;
          best = e;
        }
      }
      return best;
    }

    var loops = [];
    outMap.forEach(function (edges) {
      for (var i = 0; i < edges.length; i++) {
        var startEdge = edges[i];
        if (startEdge.used) continue;

        var pts = [];
        var cur = startEdge;
        var startKey = startEdge.y1 * stride + startEdge.x1;
        var guard = 0;
        var maxSteps = (w + 1) * (h + 1) * 4;

        while (cur && !cur.used && guard < maxSteps) {
          cur.used = true;
          pts.push([cur.x1, cur.y1]);
          var nextKey = cur.y2 * stride + cur.x2;
          if (nextKey === startKey) break;
          var nextList = outMap.get(nextKey);
          if (!nextList) break;
          cur = pickNextEdge(nextList, cur.x2 - cur.x1, cur.y2 - cur.y1);
          guard++;
        }

        if (pts.length >= 4) {
          loops.push(mergeCollinear(pts));
        }
      }
    });

    return loops;
  }

  function mergeCollinear(pts) {
    var n = pts.length;
    if (n < 3) return pts;
    var out = [];
    for (var i = 0; i < n; i++) {
      var prev = pts[(i - 1 + n) % n];
      var curr = pts[i];
      var next = pts[(i + 1) % n];
      var cross =
        (curr[0] - prev[0]) * (next[1] - curr[1]) -
        (curr[1] - prev[1]) * (next[0] - curr[0]);
      if (Math.abs(cross) > 1e-6) {
        out.push(curr);
      }
    }
    return out;
  }

  function signedArea(pts) {
    var sum = 0;
    for (var i = 0, n = pts.length; i < n; i++) {
      var a = pts[i];
      var b = pts[(i + 1) % n];
      sum += a[0] * b[1] - b[0] * a[1];
    }
    return sum * 0.5;
  }

  function pointSegDistSq(p, a, b) {
    var dx = b[0] - a[0];
    var dy = b[1] - a[1];
    var lenSq = dx * dx + dy * dy;
    if (lenSq < 1e-9) {
      var ex = p[0] - a[0];
      var ey = p[1] - a[1];
      return ex * ex + ey * ey;
    }
    var t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq;
    if (t < 0) t = 0;
    if (t > 1) t = 1;
    var projX = a[0] + t * dx;
    var projY = a[1] + t * dy;
    var rx = p[0] - projX;
    var ry = p[1] - projY;
    return rx * rx + ry * ry;
  }

  function dpOpen(pts, epsSq) {
    if (pts.length <= 2) return pts;
    var maxDist = -1;
    var idx = -1;
    var first = pts[0];
    var last = pts[pts.length - 1];
    for (var i = 1; i < pts.length - 1; i++) {
      var d = pointSegDistSq(pts[i], first, last);
      if (d > maxDist) {
        maxDist = d;
        idx = i;
      }
    }
    if (maxDist > epsSq && idx > 0) {
      var left = dpOpen(pts.slice(0, idx + 1), epsSq);
      var right = dpOpen(pts.slice(idx), epsSq);
      return left.slice(0, left.length - 1).concat(right);
    }
    return [first, last];
  }

  function simplifyClosedLoop(pts, eps) {
    if (pts.length <= 4 || eps <= 0) return pts;
    var farIdx = 1;
    var farDist = -1;
    for (var i = 1; i < pts.length; i++) {
      var dx = pts[i][0] - pts[0][0];
      var dy = pts[i][1] - pts[0][1];
      var d = dx * dx + dy * dy;
      if (d > farDist) {
        farDist = d;
        farIdx = i;
      }
    }
    var epsSq = eps * eps;
    var half1 = dpOpen(pts.slice(0, farIdx + 1), epsSq);
    var half2 = dpOpen(pts.slice(farIdx).concat([pts[0]]), epsSq);
    var combined = half1.slice(0, half1.length - 1).concat(half2.slice(0, half2.length - 1));
    return combined.length >= 3 ? combined : pts;
  }

  function snapOrthogonal(pts) {
    if (pts.length < 3) return pts;
    var out = pts.map(function (p) {
      return [p[0], p[1]];
    });
    var tanMax = Math.tan((8 * Math.PI) / 180);
    var n = out.length;

    for (var i = 0; i < n; i++) {
      var a = out[i];
      var b = out[(i + 1) % n];
      var dx = Math.abs(b[0] - a[0]);
      var dy = Math.abs(b[1] - a[1]);
      if (dx > 0 && dy / dx < tanMax) {
        var midY = (a[1] + b[1]) * 0.5;
        a[1] = midY;
        b[1] = midY;
      } else if (dy > 0 && dx / dy < tanMax) {
        var midX = (a[0] + b[0]) * 0.5;
        a[0] = midX;
        b[0] = midX;
      }
    }
    return mergeCollinear(out);
  }

  function pointInPolygon(pt, poly) {
    var x = pt[0];
    var y = pt[1];
    var inside = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var xi = poly[i][0];
      var yi = poly[i][1];
      var xj = poly[j][0];
      var yj = poly[j][1];
      var intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function extractWallPolygons(rgba, w, h, opts) {
    var cfg = opts || {};
    var mode = cfg.mode || 'solid_fill';
    var threshold = cfg.threshold !== undefined ? cfg.threshold : 205;
    var denoiseRadius = cfg.denoiseRadius !== undefined ? cfg.denoiseRadius : 2;
    var maxWallPx = cfg.maxWallPx !== undefined ? cfg.maxWallPx : 14;
    var minAreaPx = cfg.minAreaPx !== undefined ? cfg.minAreaPx : 30;
    var simplifyEps = cfg.simplifyEps !== undefined ? cfg.simplifyEps : 1.8;
    var orthoSnap = cfg.orthoSnap !== undefined ? cfg.orthoSnap : true;
    var scaleToOrig = cfg.scaleToOrig || 1.0;

    var mask = binarizeRgba(rgba, w, h, threshold);

    if (mode === 'cad_outline') {
      mask = fillDoubleLineWalls(mask, w, h, maxWallPx);
    } else if (mode === 'single_line') {
      mask = thickenSingleLineWalls(mask, w, h, Math.max(1, denoiseRadius));
    } else if (denoiseRadius > 0) {
      mask = morphStep(mask, w, h, denoiseRadius, true);
      mask = morphStep(mask, w, h, denoiseRadius, false);
    }

    var rawLoops = traceBoundaryLoops(mask, w, h);
    var outers = [];
    var holes = [];

    for (var i = 0; i < rawLoops.length; i++) {
      var area = signedArea(rawLoops[i]);
      if (Math.abs(area) < minAreaPx) continue;

      var simp = simplifyClosedLoop(rawLoops[i], simplifyEps);
      if (orthoSnap) {
        simp = snapOrthogonal(simp);
      }
      if (simp.length < 3) continue;

      var scaled = simp.map(function (p) {
        return [
          Math.round(p[0] * scaleToOrig * 100) / 100,
          Math.round(p[1] * scaleToOrig * 100) / 100
        ];
      });

      if (area > 0) {
        outers.push({ outer: scaled, area: Math.abs(area), holes: [] });
      } else {
        holes.push({ pts: scaled, area: Math.abs(area) });
      }
    }

    for (var hIdx = 0; hIdx < holes.length; hIdx++) {
      var hole = holes[hIdx];
      var sample = hole.pts[0];
      var bestOuter = null;
      var bestArea = Infinity;
      for (var oIdx = 0; oIdx < outers.length; oIdx++) {
        var cand = outers[oIdx];
        if (cand.area > hole.area && cand.area < bestArea && pointInPolygon(sample, cand.outer)) {
          bestArea = cand.area;
          bestOuter = cand;
        }
      }
      if (bestOuter) {
        bestOuter.holes.push(hole.pts);
      }
    }

    return outers.map(function (item) {
      return { outer: item.outer, holes: item.holes };
    });
  }

  function toMillimeterPolygons(pixelPolygons, origHeightPx, mmPerPx) {
    function convertRing(ring) {
      return ring.map(function (p) {
        return [
          Math.round(p[0] * mmPerPx * 10) / 10,
          Math.round((origHeightPx - p[1]) * mmPerPx * 10) / 10
        ];
      });
    }
    return pixelPolygons.map(function (poly) {
      return {
        outer: convertRing(poly.outer),
        holes: poly.holes.map(convertRing)
      };
    });
  }

  var api = {
    downsampleMinLuma: downsampleMinLuma,
    extractWallPolygons: extractWallPolygons,
    toMillimeterPolygons: toMillimeterPolygons,
    signedArea: signedArea
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.Auto3DVectorizer = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
