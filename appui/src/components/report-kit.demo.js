/* Gallery demo for report-kit.js - shown by the AppUI Guide (platform/appui_guide) Components gallery.
 * Kept next to the component; the AppUI catalog (framework/appui_catalog.py) finds it by the .demo.js suffix.
 * demo(host, kit) mounts into host and may return a cleanup (function or {destroy}); kit = {el, btn, esc}. */
(function () {
  var kit = window.AppUIDemos.kit, el = kit.el;
  AppUIDemos.register({
    name: "ReportKit", global: "AppUIReportKit",
    what: "The runtime of an HTML report: blocks (chart / table / metric / verdict / note) with stable ids, calling read-only app tools; a failing block shows an error card.",
    needs: ["chart", "dataTable"],
    code: "await AppUIAssets.load('reportKit');\nconst r = AppUIReportKit.init({title: 'Demo', root: host, auto: false});\nr.metric('M1', {value: 120, baseline: 100, better: 'higher', unit: 'Mbit/s'});\nr.table('T1', [{cell: 'a', mbps: 10}]);\nr.verdict('V1', {question: 'Better?', answer: 'Yes', confidence: 'high', evidence: ['M1']});\n// tools: await r.tool('<app>.<op>', args)  (read_only + http ops only)",
    demo: function (host) {
      var box = el("div", { style: "min-height:260px" });
      host.appendChild(box);
      var r = AppUIReportKit.init({ title: "Report kit demo", root: box, auto: false, embedded: true });
      r.metric("M1", { label: "Throughput", value: 120, baseline: 100, better: "higher", unit: "Mbit/s" });
      r.table("T1", [{ cell: "a", mbps: 10 }, { cell: "b", mbps: 40 }], { height: 140 });
      r.chart("C1", { title: "Throughput", mark: "line", encoding: { x: { field: "t" }, y: { field: "mbps" } }, columns: { t: [1, 2, 3, 4], mbps: [10, 40, 25, 60] }, height: 180 });
      r.block("C2", { title: "A custom block that fails", kind: "custom" }, async function () { await r.tool("analytics/report.nope", {}); });
      r.verdict("V1", { question: "Is it better?", answer: "Yes, by 20%", confidence: "high", evidence: ["M1", "T1"] });
      return { destroy: function () { r.blocks.forEach(function (id) { /* blocks clean up with the box */ }); box.textContent = ""; } };
    },
  });
})();
