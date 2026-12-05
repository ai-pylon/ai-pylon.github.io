/** AppUIChartFields — choose x, multiple y columns, and an optional group from result columns.
 * Usage: const picker = AppUIChartFields.create({container, onChange: fields => {}});
 * picker.setColumns(['time', 'dl', 'ul'], {x: 'time', y: ['dl', 'ul']});
 */
window.AppUIChartFields = {create({container, onChange}) {
  const controls = {};
  const box = document.createElement('div');
  box.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap';
  for (const key of ['x', 'y', 'color']) {
    const label = document.createElement('label'), select = document.createElement('select');
    label.textContent = key === 'color' ? 'group ' : key + ' ';
    select.setAttribute('aria-label', key === 'y' ? 'Y columns (multiple)' : key + ' column');
    if (key === 'y') { select.multiple = true; select.size = 4; }
    select.addEventListener('change', () => onChange && onChange({x: controls.x.value,
      y: Array.from(controls.y.selectedOptions, opt => opt.value), color: controls.color.value}));
    controls[key] = select; label.appendChild(select); box.appendChild(label);
  }
  container.appendChild(box);
  return {
    setColumns(names, fields = {}) {
      for (const [key, select] of Object.entries(controls)) {
        select.replaceChildren();
        for (const name of key === 'color' ? [''].concat(names) : names) {
          const option = document.createElement('option'); option.value = name; option.textContent = name || '(none)';
          option.selected = key === 'y' ? (Array.isArray(fields.y) ? fields.y : String(fields.y || '').split(',').map(s => s.trim())).includes(name) : fields[key] === name;
          select.appendChild(option);
        }
      }
    },
    destroy() { box.remove(); }
  };
}};
