// Plot preset for static/preset/plot.js

window.presetPlotCharts = [
  {
    "id": 2,
    "name": "Cell+Partition Util",
    "traces": [
      {
        "name": "partition_res_util_dl (merged)",
        "mergeFiles": ["A20241126.1945-2000_CellTrace_DU0_1_1.parquet_2059", "A20241126.2000-2015_CellTrace_DU0_1_1.parquet_2059"],
        "visible": true,
        "xCol": "time",
        "yCol": "partition_res_util_dl",
        "groupCol": "",
        "traceType": "bar"
      },
      {
        "name": "cell_res_util_dl (merged)",
        "mergeFiles": ["A20241126.1945-2000_CellTrace_DU0_1_1.parquet_2011", "A20241126.2000-2015_CellTrace_DU0_1_1.parquet_2011"],
        "visible": true,
        "xCol": "time",
        "yCol": "cell_res_util_dl",
        "groupCol": "",
        "traceType": "scatter"
      },
      {
        "name": "residual_res_util_dl (merged)",
        "mergeFiles": ["A20241126.1945-2000_CellTrace_DU0_1_1.parquet_2011", "A20241126.2000-2015_CellTrace_DU0_1_1.parquet_2011"],
        "visible": true,
        "xCol": "time",
        "yCol": "residual_res_util_dl",
        "groupCol": "",
        "traceType": "bar"
      },
      {
        "name": "priority_res_util_dl (merged)",
        "mergeFiles": ["A20241126.1945-2000_CellTrace_DU0_1_1.parquet_2011", "A20241126.2000-2015_CellTrace_DU0_1_1.parquet_2011"],
        "visible": true,
        "xCol": "time",
        "yCol": "priority_res_util_dl",
        "groupCol": "",
        "traceType": "bar"
      }
    ]
  },
  {
    "id": 0,
    "name": "New Chart",
    "traces": [
      {
        "name": "A20241126.1915-1930_CellTrace_DU0_1_1.parquet/2059",
        "fileKey": "A20241126.1915-1930_CellTrace_DU0_1_1.parquet_2059",
        "visible": true,
        "xCol": "time",
        "yCol": "per_cellpartition_mac_rbsym_used_pdsch",
        "groupCol": ""
      },
      {
        "name": "A20241126.1930-1945_CellTrace_DU0_1_1.parquet/2059",
        "fileKey": "A20241126.1930-1945_CellTrace_DU0_1_1.parquet_2059",
        "visible": true,
        "xCol": "time",
        "yCol": "per_cellpartition_mac_rbsym_used_pdsch",
        "groupCol": ""
      },
      {
        "name": "A20241126.1945-2000_CellTrace_DU0_1_1.parquet/2059",
        "fileKey": "A20241126.1945-2000_CellTrace_DU0_1_1.parquet_2059",
        "visible": true,
        "xCol": "time",
        "yCol": "per_cellpartition_mac_rbsym_used_pdsch",
        "groupCol": ""
      },
      {
        "name": "A20241126.2000-2015_CellTrace_DU0_1_1.parquet/2059",
        "fileKey": "A20241126.2000-2015_CellTrace_DU0_1_1.parquet_2059",
        "visible": true,
        "xCol": "time",
        "yCol": "per_cellpartition_mac_rbsym_used_pdsch",
        "groupCol": ""
      },
      {
        "name": "A20241126.1915-1930_CellTrace_DU0_1_1.parquet/2059",
        "fileKey": "A20241126.1915-1930_CellTrace_DU0_1_1.parquet_2059",
        "visible": true,
        "xCol": "time",
        "yCol": "per_cellpartition_mac_rbsym_total_avail_dl",
        "groupCol": ""
      },
      {
        "name": "A20241126.1930-1945_CellTrace_DU0_1_1.parquet/2059",
        "fileKey": "A20241126.1930-1945_CellTrace_DU0_1_1.parquet_2059",
        "visible": true,
        "xCol": "time",
        "yCol": "per_cellpartition_mac_rbsym_total_avail_dl",
        "groupCol": ""
      },
      {
        "name": "A20241126.1945-2000_CellTrace_DU0_1_1.parquet/2059",
        "fileKey": "A20241126.1945-2000_CellTrace_DU0_1_1.parquet_2059",
        "visible": true,
        "xCol": "time",
        "yCol": "per_cellpartition_mac_rbsym_total_avail_dl",
        "groupCol": ""
      },
      {
        "name": "A20241126.2000-2015_CellTrace_DU0_1_1.parquet/2059",
        "fileKey": "A20241126.2000-2015_CellTrace_DU0_1_1.parquet_2059",
        "visible": true,
        "xCol": "time",
        "yCol": "per_cellpartition_mac_rbsym_total_avail_dl",
        "groupCol": ""
      }
    ]
  },
  {
    "id": 1,
    "name": "Cell Resource Utilization DL",
    "traces": [
      {
        "name": "A20241126.1945-2000_CellTrace_DU0_1_1.parquet/2011",
        "fileKey": "A20241126.1945-2000_CellTrace_DU0_1_1.parquet_2011",
        "visible": true,
        "xCol": "time",
        "yCol": "cell_res_util_dl",
        "groupCol": ""
      },
      {
        "name": "A20241126.2000-2015_CellTrace_DU0_1_1.parquet/2011",
        "fileKey": "A20241126.2000-2015_CellTrace_DU0_1_1.parquet_2011",
        "visible": true,
        "xCol": "time",
        "yCol": "cell_res_util_dl",
        "groupCol": ""
      }
    ],
    "showLegend": true
  }
];

window.presetActiveChartId = 2;

window.presetNextChartId = 3;