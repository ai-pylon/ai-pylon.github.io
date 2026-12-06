// Column preset for static/preset/column.js

window.presetCustomColumns = [
  {"name":"rrp_index","formula":"(partition_id+2)+service_id","description":null,"filter":"2059"},
  {"name":"partition_res_util_dl","formula":"100*per_cellpartition_mac_rbsym_used_pdsch/per_cellpartition_mac_rbsym_total_avail_dl","description":null,"filter":"2059"},
  {"name":"cell_res_util_dl","formula":"(100*(per_cell_mac_rbsym_used_pdcch_type_a+per_cell_mac_rbsym_used_pdcch_type_b+per_cell_mac_rbsym_used_pdsch_type_a+per_cell_mac_rbsym_used_pdsch_type_a_broadcast+per_cell_mac_rbsym_used_csi_rs)/per_cell_mac_rbsym_total_avail_dl).toFixed(2)","description":null,"filter":"2011"},
  {"name":"residual_res_util_dl","formula":"(100*per_cell_mac_rbsym_used_pdsch_residual_partition/per_cell_mac_rbsym_total_avail_dl).toFixed(2)","description":null,"filter":"2011"},
  {"name":"priority_res_util_dl","formula":"(100*per_cell_mac_rbsym_used_pdsch_priority_partition/per_cell_mac_rbsym_total_avail_dl).toFixed(2)","description":null,"filter":"2011"}
];

window.presetHiddenColumns = [
  {"name":"gnb_du_id","filter":"2059"},
  {"name":"gnb_id_length","filter":"2059"},
  {"name":"gnb_id","filter":"2059"},
  {"name":"main_plmn_id","filter":"2059"},
  {"name":"time_stamp","filter":"2059"},
  {"name":"time_stamp","filter":"2011"},
  {"name":"main_plmn_id","filter":"2011"},
  {"name":"gnb_id","filter":"2011"},
  {"name":"gnb_id_length","filter":"2011"},
  {"name":"gnb_du_id","filter":"2011"}
];

window.presetColumnRenames = [];

window.presetColumnFilters = [
  {"column":"rrp_index","operator":"equals","value":"3","file":"2059"}
];

window.presetColumnOrders = {
  "2011": {"cell_res_util_dl":{"after":"nci"},"residual_res_util_dl":{"after":"cell_res_util_dl"},"priority_res_util_dl":{"after":"residual_res_util_dl"}},
  "2059": {"rrp_index":{"after":"time"},"partition_res_util_dl":{"after":"rrp_index"}}
};