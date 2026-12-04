import sys,tempfile,json,unittest
from pathlib import Path
from contextlib import nullcontext
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from googlevm_mcp.jobs import Jobs,publish
class YoutubeQueue(unittest.TestCase):
 def setUp(self):
  self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup);self.jobs=Jobs(self.temp.name);self.active=set();self.launched=[]
  for name,value in [('_queue_guard',lambda owner:nullcontext()),('_service_active',lambda owner,jid:jid in self.active),('_launch',self.launch)]:
   p=patch.object(Jobs,name,value);p.start();self.addCleanup(p.stop)
 def launch(self,path,youtube=False):self.launched.append(path.name);self.active.add(path.name)
 def submit(self):return self.jobs.submit({'kind':'youtube'},'owner','session')['job_id']
 def test_twenty_jobs_only_start_one_process(self):
  ids=[self.submit() for _ in range(20)];self.assertEqual(self.launched,[ids[0]])
  r=self.jobs.get(ids[1],'owner');self.assertEqual(r['status'],'queued');self.assertNotIn('launched_at',r)
  first=self.jobs.path(ids[0]);publish(first/'status.json',{'ok':True,'status':'done','job_id':ids[0]})
  self.jobs._start_next_youtube();self.assertEqual(self.launched,[ids[0],ids[1]])
 def test_dead_capture_not_replayed_and_next_pending_is_started(self):
  first=self.submit();second=self.submit();self.active.clear();self.jobs._start_next_youtube()
  self.assertEqual(json.loads((self.jobs.path(first)/'status.json').read_text())['status'],'interrupted');self.assertEqual(self.launched,[first,second])
 def test_ambiguous_legacy_queued_receipt_needs_review(self):
  path=Path(self.temp.name)/('a'*32);path.mkdir();publish(path/'input.json',{'kind':'youtube','principal':'owner'});publish(path/'status.json',{'status':'queued','job_id':path.name})
  self.jobs._start_next_youtube();self.assertEqual(self.launched,[]);self.assertEqual(json.loads((path/'status.json').read_text())['status'],'interrupted')
 def test_other_principal_cannot_read_receipt(self):
  job=self.submit()
  with self.assertRaises(ValueError):self.jobs.get(job,'another-owner')
if __name__=='__main__':unittest.main()
