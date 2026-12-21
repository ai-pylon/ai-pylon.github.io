/* Gallery demo for chart.js - shown by the AppUI Guide (platform/appui_guide) Components gallery.
 * Kept next to the component; the AppUI catalog (framework/appui_catalog.py) finds it by the .demo.js suffix.
 * demo(host, kit) mounts into host and may return a cleanup (function or {destroy}); kit = {el, btn, esc}. */
(function () {
  var kit = window.AppUIDemos.kit, el = kit.el, btn = kit.btn;
  AppUIDemos.register({
    name: "Chart", global: "AppUIChart",
    what: "A declarative chart (mark + encoding over columns) drawn with the vendored Plotly; follows the theme.",
    code: "var chart = AppUIChart.create({ container: host });\nchart.render({ chart: { title: 'Throughput', mark: 'line', encoding: { x: { field: 't' }, y: { field: 'mbps' } } },\n  columns: { t: [1, 2, 3, 4], mbps: [10, 40, 25, 60] } });",
    demo: function (host) {
      var box = el("div", { style: "width:100%;height:220px" });
      host.appendChild(box);
      var chart = AppUIChart.create({ container: box });
      chart.render({ chart: { title: "Throughput", mark: "line", encoding: { x: { field: "t", title: "t" }, y: { field: "mbps", title: "Mbit/s" } } },
        columns: { t: [1, 2, 3, 4, 5, 6], mbps: [10, 40, 25, 60, 35, 70] } });
      // report marks: delta bars (green = better when higher) and an annotated line (a test window + a config change)
      var box2 = el("div", { style: "width:100%;height:200px;margin-top:8px" });
      host.appendChild(box2);
      var c2 = AppUIChart.create({ container: box2 });
      c2.render({ chart: { title: "ON - OFF", mark: "delta", better: "higher", encoding: { x: { field: "t" }, y: { field: "d", title: "delta Mbit/s" } } },
        columns: { t: [1, 2, 3, 4, 5, 6], d: [5, -3, 12, 8, -6, 20] } });
      var box3 = el("div", { style: "width:100%;height:200px;margin-top:8px" });
      host.appendChild(box3);
      var c3 = AppUIChart.create({ container: box3 });
      c3.render({ chart: { title: "Annotated", mark: "line", encoding: { x: { field: "t" }, y: { field: "mbps" } },
        annotations: [{ from: 2, to: 4, label: "test window", kind: "window" }, { at: 5, label: "config change", kind: "change" }] },
        columns: { t: [1, 2, 3, 4, 5, 6], mbps: [10, 40, 25, 60, 35, 70] } });
      // a band: p10-p90 shaded around a median line, per series
      var box4 = el("div", { style: "width:100%;height:200px;margin-top:8px" });
      host.appendChild(box4);
      var c4 = AppUIChart.create({ container: box4 });
      c4.render({ chart: { title: "Median with p10-p90 band", mark: "line", band: { lo: "p10", hi: "p90" },
        encoding: { x: { field: "t" }, y: { field: "med", title: "Mbit/s" }, color: { field: "s" } } },
        columns: { t: [1, 2, 3, 4, 1, 2, 3, 4], s: ["A", "A", "A", "A", "B", "B", "B", "B"], med: [10, 14, 12, 16, 30, 28, 33, 31],
          p10: [6, 9, 8, 10, 22, 20, 25, 24], p90: [15, 20, 17, 23, 40, 36, 41, 39] } });
      return { destroy: function () { chart.destroy(); c2.destroy(); c3.destroy(); c4.destroy(); } };
    },
  });
})();
