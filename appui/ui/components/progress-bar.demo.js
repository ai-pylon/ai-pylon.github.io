/* Demo for AppUIProgressBar */
export default {
  title: 'Progress Bar',
  render(container) {
    const pb = window.AppUIProgressBar.create({
      label: 'Enriching metadata',
      value: 3,
      max: 5,
      meta: '3 / 5 (60%)',
      detail: 'Fetched 123AV, Poomki, AVDBS…',
    });
    const ind = window.AppUIProgressBar.create({
      label: 'Waiting for worker',
      indeterminate: true,
      detail: 'Connecting to remote service…',
    });
    container.style.display = 'flex';
    container.style.flexDirection = 'column';
    container.style.gap = '10px';
    container.append(pb.el, ind.el);
  },
};
