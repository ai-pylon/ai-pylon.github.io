AppUIDemos.register({global: 'AppUIParamFields', name: 'Param fields',
  what: 'Compact inputs for declared parameters: a select for choices, a number input with min/max and a unit.',
  demo(host) {
    const f = AppUIParamFields.create({container: host, debounceMs: 200, params: [
      {name: 'scs', title: 'SCS', type: 'choice', values: ['auto', '15', '30', '60', '120'], default: 'auto', unit: 'kHz'},
      {name: 'bandwidth_mhz', title: 'Bandwidth', type: 'number', min: 0, max: 400, unit: 'MHz', required: true}],
      onChange: v => f.setNote(JSON.stringify(v))});
    f.setNote('change a value');
    return f;
  }
});
