AppUIDemos.register({global: 'AppUIChartFields', name: 'Chart fields',
  what: 'Choose chart columns from a query result, including multiple y columns.',
  demo(host) {
    const picker = AppUIChartFields.create({container: host});
    picker.setColumns(['time', 'dl_share', 'ul_share', 'cell'], {x: 'time', y: ['dl_share', 'ul_share'], color: 'cell'});
    return picker;
  }
});
