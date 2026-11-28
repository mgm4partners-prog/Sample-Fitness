/* ==========================================================================
   GymFlow - core/charts.js
   Dependency-free SVG charts. All functions render into a container element.

   GM.charts.bar(el, {labels:[], series:[{name, values:[], color}], height, stacked, format, horizontal})
   GM.charts.line(el, {labels:[], series:[{name, values:[], color}], height, area, format})
   GM.charts.donut(el, {items:[{label, value, color}], height, centerLabel, format})
   GM.charts.sparkline(values, {color, width, height}) -> svg string
   GM.charts.heatmap(el, {rows:[label], cols:[label], values:[[n]], format})
   GM.charts.legend(series) -> html string
   ========================================================================== */
(function (GM) {
  'use strict';

  var u = GM.utils;
  var NS = 'http://www.w3.org/2000/svg';

  function niceMax(v) {
    if (v <= 0) return 1;
    var exp = Math.pow(10, Math.floor(Math.log10(v)));
    var f = v / exp;
    var nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
    return nice * exp;
  }

  function colorAt(i, s) { return (s && s.color) || u.PALETTE[i % u.PALETTE.length]; }

  function legend(series) {
    return '<div class="chart-legend">' + series.map(function (s, i) {
      return '<span class="legend-item"><i style="background:' + colorAt(i, s) + '"></i>' + u.esc(s.name || s.label) + '</span>';
    }).join('') + '</div>';
  }

  function tooltip(el) {
    var tip = el.querySelector('.chart-tip');
    if (!tip) {
      tip = document.createElement('div');
      tip.className = 'chart-tip';
      el.appendChild(tip);
    }
    return {
      show: function (html, x, y) {
        tip.innerHTML = html;
        tip.style.display = 'block';
        var w = tip.offsetWidth;
        var left = Math.min(Math.max(0, x - w / 2), el.clientWidth - w);
        tip.style.left = left + 'px';
        tip.style.top = Math.max(0, y - tip.offsetHeight - 10) + 'px';
      },
      hide: function () { tip.style.display = 'none'; }
    };
  }

  function prepare(el, opts) {
    el.classList.add('chart');
    el.innerHTML = '';
    var width = Math.max(240, el.clientWidth || 600);
    var height = opts.height || 240;
    return { width: width, height: height };
  }

  function yAxis(g, max, plot, format) {
    var ticks = 4, out = '';
    for (var i = 0; i <= ticks; i++) {
      var v = max / ticks * i;
      var y = plot.top + plot.h - (v / max) * plot.h;
      out += '<line class="grid" x1="' + plot.left + '" x2="' + (plot.left + plot.w) + '" y1="' + y + '" y2="' + y + '"/>' +
        '<text class="axis" x="' + (plot.left - 8) + '" y="' + (y + 4) + '" text-anchor="end">' + u.esc(format(v, true)) + '</text>';
    }
    return out;
  }

  function xLabels(labels, plot, step) {
    var every = Math.max(1, Math.ceil(labels.length / Math.max(1, Math.floor(plot.w / 56))));
    return labels.map(function (l, i) {
      if (i % every !== 0) return '';
      var x = plot.left + step * i + step / 2;
      return '<text class="axis" x="' + x + '" y="' + (plot.top + plot.h + 18) + '" text-anchor="middle">' + u.esc(l) + '</text>';
    }).join('');
  }

  function defaultFormat(v, axis) { return axis ? u.fmtCompact(v) : u.fmtNumber(v, v % 1 ? 1 : 0); }

  /* -------------------------------------------------------------- bar */
  function bar(el, opts) {
    var dim = prepare(el, opts);
    var labels = opts.labels || [];
    var series = opts.series || [];
    var format = opts.format || defaultFormat;
    if (!labels.length) { el.innerHTML = '<div class="chart-empty">No data</div>'; return; }
    var plot = { left: 48, top: 12, w: dim.width - 60, h: dim.height - 40 };
    var max;
    if (opts.stacked) {
      max = Math.max.apply(null, labels.map(function (_, i) { return u.sumBy(series, function (s) { return s.values[i]; }); }));
    } else {
      max = Math.max.apply(null, series.map(function (s) { return Math.max.apply(null, s.values.concat([0])); }));
    }
    max = niceMax(max);
    var step = plot.w / labels.length;
    var groupW = step * 0.7;
    var barW = opts.stacked ? groupW : groupW / Math.max(1, series.length);
    var svg = '<svg width="' + dim.width + '" height="' + dim.height + '" viewBox="0 0 ' + dim.width + ' ' + dim.height + '">' +
      yAxis(null, max, plot, format);
    labels.forEach(function (lab, i) {
      var acc = 0;
      series.forEach(function (s, si) {
        var v = Number(s.values[i]) || 0;
        var h = (v / max) * plot.h;
        var x = plot.left + step * i + (step - groupW) / 2 + (opts.stacked ? 0 : barW * si);
        var y = plot.top + plot.h - h - (opts.stacked ? acc : 0);
        if (opts.stacked) acc += h;
        svg += '<rect class="bar" data-i="' + i + '" x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + Math.max(1, barW - 2).toFixed(1) +
          '" height="' + Math.max(0, h).toFixed(1) + '" rx="3" fill="' + colorAt(si, s) + '"/>';
      });
      svg += '<rect class="hit" data-i="' + i + '" x="' + (plot.left + step * i) + '" y="' + plot.top + '" width="' + step + '" height="' + plot.h + '" fill="transparent"/>';
    });
    svg += xLabels(labels, plot, step) + '</svg>';
    el.innerHTML = svg + (series.length > 1 || opts.legend ? legend(series) : '');
    bindHover(el, labels, series, format, function (i) { return plot.left + step * i + step / 2; }, plot.top);
  }

  /* ------------------------------------------------------------- line */
  function line(el, opts) {
    var dim = prepare(el, opts);
    var labels = opts.labels || [];
    var series = opts.series || [];
    var format = opts.format || defaultFormat;
    if (!labels.length) { el.innerHTML = '<div class="chart-empty">No data</div>'; return; }
    var plot = { left: 48, top: 12, w: dim.width - 60, h: dim.height - 40 };
    var max = niceMax(Math.max.apply(null, series.map(function (s) { return Math.max.apply(null, s.values.concat([0])); })));
    var step = plot.w / labels.length;
    var px = function (i) { return plot.left + step * i + step / 2; };
    var py = function (v) { return plot.top + plot.h - ((Number(v) || 0) / max) * plot.h; };
    var svg = '<svg width="' + dim.width + '" height="' + dim.height + '" viewBox="0 0 ' + dim.width + ' ' + dim.height + '">' +
      yAxis(null, max, plot, format);
    series.forEach(function (s, si) {
      var c = colorAt(si, s);
      var pts = s.values.map(function (v, i) { return px(i).toFixed(1) + ',' + py(v).toFixed(1); });
      if (opts.area) {
        svg += '<path d="M' + px(0) + ',' + (plot.top + plot.h) + ' L' + pts.join(' L') + ' L' + px(s.values.length - 1) + ',' + (plot.top + plot.h) +
          ' Z" fill="' + u.hexToRgba(c, 0.12) + '"/>';
      }
      svg += '<polyline fill="none" stroke="' + c + '" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points="' + pts.join(' ') + '"/>';
      s.values.forEach(function (v, i) {
        svg += '<circle class="dot" data-i="' + i + '" cx="' + px(i).toFixed(1) + '" cy="' + py(v).toFixed(1) + '" r="3" fill="' + c + '"/>';
      });
    });
    svg += '<line class="crosshair" x1="0" x2="0" y1="' + plot.top + '" y2="' + (plot.top + plot.h) + '" style="display:none"/>';
    labels.forEach(function (_, i) {
      svg += '<rect class="hit" data-i="' + i + '" x="' + (plot.left + step * i) + '" y="' + plot.top + '" width="' + step + '" height="' + plot.h + '" fill="transparent"/>';
    });
    svg += xLabels(labels, plot, step) + '</svg>';
    el.innerHTML = svg + (series.length > 1 || opts.legend ? legend(series) : '');
    bindHover(el, labels, series, format, px, plot.top);
  }

  function bindHover(el, labels, series, format, xFn, top) {
    var tip = tooltip(el);
    var svg = el.querySelector('svg');
    var cross = svg.querySelector('.crosshair');
    svg.addEventListener('mousemove', function (e) {
      var t = e.target.closest('[data-i]');
      if (!t) { tip.hide(); if (cross) cross.style.display = 'none'; return; }
      var i = +t.getAttribute('data-i');
      var html = '<strong>' + u.esc(labels[i]) + '</strong>' + series.map(function (s, si) {
        return '<div><i style="background:' + colorAt(si, s) + '"></i>' + u.esc(s.name || '') + ' <b>' + u.esc(format(s.values[i] || 0)) + '</b></div>';
      }).join('');
      var x = xFn(i);
      if (cross) { cross.setAttribute('x1', x); cross.setAttribute('x2', x); cross.style.display = ''; }
      tip.show(html, x, top + 20);
    });
    svg.addEventListener('mouseleave', function () { tip.hide(); if (cross) cross.style.display = 'none'; });
  }

  /* ------------------------------------------------------------ donut */
  function donut(el, opts) {
    var dim = prepare(el, opts);
    var items = (opts.items || []).filter(function (x) { return x.value > 0; });
    var format = opts.format || defaultFormat;
    var total = u.sumBy(items, 'value');
    if (!total) { el.innerHTML = '<div class="chart-empty">No data</div>'; return; }
    var size = Math.min(dim.height, 220);
    var r = size / 2 - 6, inner = r * 0.62, cx = size / 2, cy = size / 2;
    var angle = -Math.PI / 2;
    var svg = '<svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '">';
    items.forEach(function (it, i) {
      var frac = it.value / total;
      var a2 = angle + frac * Math.PI * 2;
      var large = frac > 0.5 ? 1 : 0;
      var c = colorAt(i, it);
      if (frac >= 0.9999) {
        svg += '<circle data-i="' + i + '" cx="' + cx + '" cy="' + cy + '" r="' + ((r + inner) / 2) + '" fill="none" stroke="' + c + '" stroke-width="' + (r - inner) + '"/>';
      } else {
        var p = function (a, rad) { return (cx + Math.cos(a) * rad).toFixed(2) + ',' + (cy + Math.sin(a) * rad).toFixed(2); };
        svg += '<path class="slice" data-i="' + i + '" fill="' + c + '" d="M' + p(angle, r) + ' A' + r + ',' + r + ' 0 ' + large + ' 1 ' + p(a2, r) +
          ' L' + p(a2, inner) + ' A' + inner + ',' + inner + ' 0 ' + large + ' 0 ' + p(angle, inner) + ' Z"/>';
      }
      angle = a2;
    });
    svg += '<text class="donut-total" x="' + cx + '" y="' + (cy + 2) + '" text-anchor="middle">' + u.esc(opts.centerValue !== undefined ? opts.centerValue : format(total)) + '</text>' +
      '<text class="donut-label" x="' + cx + '" y="' + (cy + 20) + '" text-anchor="middle">' + u.esc(opts.centerLabel || 'Total') + '</text></svg>';
    var leg = '<div class="donut-legend">' + items.map(function (it, i) {
      return '<div class="legend-row"><i style="background:' + colorAt(i, it) + '"></i><span>' + u.esc(it.label) + '</span><b>' +
        u.esc(format(it.value)) + '</b><small>' + (it.value / total * 100).toFixed(0) + '%</small></div>';
    }).join('') + '</div>';
    el.innerHTML = '<div class="donut-wrap">' + svg + leg + '</div>';
    var tip = tooltip(el);
    el.querySelector('svg').addEventListener('mousemove', function (e) {
      var t = e.target.closest('[data-i]');
      if (!t) { tip.hide(); return; }
      var it = items[+t.getAttribute('data-i')];
      tip.show('<strong>' + u.esc(it.label) + '</strong><div>' + u.esc(format(it.value)) + ' (' + (it.value / total * 100).toFixed(1) + '%)</div>', e.offsetX, e.offsetY);
    });
    el.querySelector('svg').addEventListener('mouseleave', tip.hide);
  }

  /* -------------------------------------------------------- sparkline */
  function sparkline(values, opts) {
    opts = opts || {};
    var w = opts.width || 100, h = opts.height || 28;
    var c = opts.color || '#4f46e5';
    if (!values || values.length < 2) return '<svg width="' + w + '" height="' + h + '"></svg>';
    var max = Math.max.apply(null, values), min = Math.min.apply(null, values);
    var span = max - min || 1;
    var pts = values.map(function (v, i) {
      return (i / (values.length - 1) * (w - 4) + 2).toFixed(1) + ',' + (h - 2 - (v - min) / span * (h - 4)).toFixed(1);
    });
    return '<svg class="sparkline" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '">' +
      '<polyline fill="none" stroke="' + c + '" stroke-width="2" stroke-linejoin="round" points="' + pts.join(' ') + '"/></svg>';
  }

  /* ---------------------------------------------------------- heatmap */
  function heatmap(el, opts) {
    el.classList.add('chart');
    var rows = opts.rows || [], cols = opts.cols || [], vals = opts.values || [];
    var format = opts.format || defaultFormat;
    var max = 0;
    vals.forEach(function (r) { r.forEach(function (v) { if (v > max) max = v; }); });
    var color = opts.color || '#4f46e5';
    var htmlOut = '<div class="heatmap" style="grid-template-columns: 56px repeat(' + cols.length + ', minmax(14px, 1fr))"><span></span>' +
      cols.map(function (c) { return '<span class="hm-col">' + u.esc(c) + '</span>'; }).join('');
    rows.forEach(function (r, ri) {
      htmlOut += '<span class="hm-row">' + u.esc(r) + '</span>';
      cols.forEach(function (c, ci) {
        var v = (vals[ri] && vals[ri][ci]) || 0;
        var a = max ? 0.08 + (v / max) * 0.92 : 0.05;
        htmlOut += '<span class="hm-cell" title="' + u.esc(r + ' ' + c + ': ' + format(v)) + '" style="background:' + u.hexToRgba(color, v ? a : 0.05) + '"></span>';
      });
    });
    el.innerHTML = htmlOut + '</div>';
  }

  /* -------------------------------------------------------- progress ring */
  function ring(pct, opts) {
    opts = opts || {};
    var size = opts.size || 64, sw = opts.stroke || 6;
    var r = (size - sw) / 2, c = 2 * Math.PI * r;
    var p = u.clamp(pct, 0, 100);
    var color = opts.color || '#4f46e5';
    return '<svg class="ring" width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '">' +
      '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="var(--border)" stroke-width="' + sw + '"/>' +
      '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="' + color + '" stroke-width="' + sw +
      '" stroke-linecap="round" stroke-dasharray="' + c.toFixed(2) + '" stroke-dashoffset="' + (c * (1 - p / 100)).toFixed(2) +
      '" transform="rotate(-90 ' + size / 2 + ' ' + size / 2 + ')"/>' +
      '<text x="50%" y="50%" dominant-baseline="central" text-anchor="middle" class="ring-text">' + Math.round(p) + '%</text></svg>';
  }

  /* Re-render charts on resize (modules call GM.charts.autoResize(el, fn)). */
  function autoResize(el, renderFn) {
    var last = el.clientWidth;
    var handler = u.debounce(function () {
      if (!document.body.contains(el)) { window.removeEventListener('resize', handler); return; }
      if (el.clientWidth !== last) { last = el.clientWidth; renderFn(); }
    }, 150);
    window.addEventListener('resize', handler);
    return function () { window.removeEventListener('resize', handler); };
  }

  GM.charts = { bar: bar, line: line, donut: donut, sparkline: sparkline, heatmap: heatmap, ring: ring, legend: legend, autoResize: autoResize };
})(window.GM);
