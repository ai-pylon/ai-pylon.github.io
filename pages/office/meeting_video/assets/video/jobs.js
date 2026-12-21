// Run a slow office/meeting_video op as a platform/work_runner background job (kind 'op') and wait for it.
// `api(op, args)` is injectable so the polling logic is testable without the page.
const defaultApi = (app, op, args) => AppUI.services.api.operation(app, op, args);

export async function runOpJob(op, args, {app = 'office/meeting_video', timeout = 1900, poll = 1000, api = defaultApi,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), isCurrent = () => true, onTick = () => {}} = {}) {
  const call = (name, a) => api('platform/work_runner', name, a);
  const submitted = await call('submit', {kind: 'op', app, op, args, timeout, confirm: true});
  if (!submitted.ok || !submitted.job?.id) throw new Error(submitted.error || submitted._error || 'Could not queue ' + op);
  while (true) {
    if (!isCurrent()) throw new Error('cancelled');
    const result = await call('get', {job_id: submitted.job.id});
    if (!result.ok) throw new Error(result.error || result._error || 'Cannot read job');
    const job = result.job;
    if (job.status === 'done') {
      if (!job.op_result?.ok) throw new Error(job.op_result?.error || job.op_result?._error || op + ' failed');
      return job.op_result;
    }
    if (!['pending', 'running'].includes(job.status)) throw new Error(job.error || op + ' job ' + job.status);
    onTick(job);
    await sleep(poll);
  }
}
