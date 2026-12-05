"""Native AppUI manifest mounting/lifecycle checks; fixture media is generated locally."""
import hashlib,json,os,tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
BASE=os.environ.get('PYLON_TEST_BASE_URL','http://127.0.0.1:8910').rstrip('/')
ROOT=Path(__file__).resolve().parents[3]
def main():
 import cv2,numpy as np
 acceptance=(ROOT/'data/acceptance').resolve();assert acceptance.is_relative_to(ROOT.resolve());acceptance.mkdir(exist_ok=True)
 errors=[];checks=[]
 with tempfile.TemporaryDirectory(prefix='vfs-sidebar-',dir=acceptance) as tmp,sync_playwright() as pw:
  folder=Path(tmp)/'folder # sample';folder.mkdir();(folder/'directory_한글').mkdir()
  for i in range(110):(folder/(f'{i:03}.txt')).write_text('fixture',encoding='utf-8')
  clip=folder/'z-clip.avi';writer=cv2.VideoWriter(str(clip),cv2.VideoWriter_fourcc(*'MJPG'),10,(320,180));assert writer.isOpened()
  for i in range(30):writer.write(np.full((180,320,3),(i*7,40,180),dtype=np.uint8))
  writer.release();original=hashlib.sha256(clip.read_bytes()).hexdigest();url='vfs://'+folder.as_posix();browser=pw.chromium.launch(channel='msedge',headless=True)
  page=browser.new_page(viewport={'width':1400,'height':950});page.set_default_timeout(25000);page.on('pageerror',lambda e:errors.append(str(e)));calls=[]
  def vfs_guard(route):
   name=route.request.url.rsplit('/',1)[-1];assert name in ('locations','list','resolve'),name;calls.append({'op':name,'args':route.request.post_data_json});route.continue_()
  page.route('**/v1/apps/file/vfs/*',vfs_guard);page.goto(BASE+'/apps/file/video/',wait_until='networkidle');expect(page.locator('.vfs-picker')).to_be_visible();expect(page.locator('#app-left')).not_to_have_attribute('hidden','');address=page.get_by_role('textbox',name='VFS folder URL',exact=True);address.fill(url);page.get_by_role('button',name='Go',exact=True).click();page.get_by_text('Load more…',exact=True).wait_for();assert page.get_by_text('z-clip.avi',exact=True).count()==0
  page.get_by_text('Load more…',exact=True).click();page.get_by_text('z-clip.avi',exact=True).click();expect(page.get_by_role('textbox',name='Video path or VFS URL',exact=True)).to_have_value(url+'/z-clip.avi');expect(page.get_by_role('button',name='Create thumbnail',exact=True)).to_be_enabled();assert page.evaluate("AppUISelectionBus.scope('files').get().url")==url+'/z-clip.avi';assert any(c['op']=='list' and c['args'].get('offset')==100 for c in calls)
  page.get_by_role('button',name='Create thumbnail',exact=True).click();page.wait_for_function('!!document.querySelector(".video-results img")?.naturalWidth',timeout=90000);expect(page.get_by_role('button',name='Create thumbnail',exact=True)).to_be_enabled();assert hashlib.sha256(clip.read_bytes()).hexdigest()==original
  page.set_viewport_size({'width':390,'height':844});page.get_by_role('button',name='Left',exact=True).click();assert page.locator('body').evaluate("b=>b.classList.contains('ai-app-compact-left-open')");assert page.locator('.vfs-picker').evaluate('(p)=>p.scrollWidth<=p.clientWidth+1');page.set_viewport_size({'width':1400,'height':950})
  before=page.locator('#app-left').evaluate("p=>p.classList.contains('ai-app-hidden')");page.keyboard.press('Control+Shift+L');page.wait_for_function('(b)=>document.querySelector("#app-left").classList.contains("ai-app-hidden")!==b',arg=before);page.keyboard.press('Control+Shift+L');page.wait_for_function('(b)=>document.querySelector("#app-left").classList.contains("ai-app-hidden")===b',arg=before)
  page.evaluate('AppUI.refresh()');expect(page.locator('.vfs-picker')).to_have_count(1);expect(page.locator('#app-main > .ai-app-resize-left')).to_have_count(1);checks.append('real manifest picker, filtered pagination, local VFS video selection/capture, mobile controls, shortcuts and refresh');page.close()

  # Main content renders before a delayed manifest, and late completion after destroy is ignored.
  page=browser.new_page(viewport={'width':1400,'height':950});page.set_default_timeout(20000);page.on('pageerror',lambda e:errors.append(str(e)));held=[]
  entries=[{'type':'vfs-files','position':'left','config':{'title':'Files','accept':['.avi']}}]
  def metadata(route):held.append(route)
  page.route('**/v1/apps',metadata);page.goto(BASE+'/apps/file/video/',wait_until='domcontentloaded');expect(page.get_by_role('heading',name='Video tools',exact=True)).to_be_visible();assert page.locator('.vfs-picker').count()==0;page.wait_for_timeout(100);assert held;page.evaluate('AppUI.destroy()')
  for route in held:
   try:route.fulfill(json={'apps':[{'app_id':'file/video','sidebars_shown':entries}]})
   except Exception:pass
  page.wait_for_timeout(250);assert page.locator('.vfs-picker').count()==0;checks.append('first paint does not wait for manifest; destroyed shell ignores late metadata');page.close()

  # Existing single/multi-tab navigation remains alive beside default providers.
  page=browser.new_page(viewport={'width':1400,'height':950});page.set_default_timeout(20000);page.on('pageerror',lambda e:errors.append(str(e)))
  page.route('**/v1/apps',lambda r:r.fulfill(json={'apps':[{'app_id':'file/video','sidebars_shown':entries}]}));page.goto(BASE+'/apps/file/video/',wait_until='networkidle');page.locator('.vfs-picker').wait_for()
  page.evaluate("""()=>{window.originalClicks=0;AppUI.createApp({id:'file-video',leftSidebar:{tabs:[{id:'own',label:'Original',render(h){const b=document.createElement('button');b.textContent='Original action';b.onclick=()=>window.originalClicks++;h.append(b);window.originalNode=b;}}]},content:{render(h){h.textContent='Keep main content';}}});}""")
  page.locator('#app-left').get_by_role('tab',name='Files',exact=True).wait_for();page.get_by_role('button',name='Original action',exact=True).click();assert page.evaluate('window.originalClicks===1&&window.originalNode===Array.from(document.querySelectorAll("#app-left button")).find(b=>b.textContent==="Original action")')
  page.locator('#app-left').get_by_role('tab',name='Files',exact=True).click();expect(page.locator('.vfs-picker')).to_be_visible();page.locator('#app-left').get_by_role('tab',name='Original',exact=True).click();page.get_by_role('button',name='Original action',exact=True).click();assert page.evaluate('window.originalClicks===2');expect(page.get_by_text('Keep main content',exact=True)).to_be_visible()
  page.evaluate("""()=>AppUI.createApp({id:'file-video',leftSidebar:{tabs:[{id:'one',label:'One',render(h){h.textContent='Pane one';}},{id:'two',label:'Two',active:true,render(h){h.textContent='Pane two';}}]},content:{render(h){h.textContent='Main';}}})""")
  files=page.locator('#app-left').get_by_role('tab',name='Files',exact=True);files.wait_for();expect(page.locator('#app-left').get_by_role('tab',name='Two',exact=True)).to_have_attribute('aria-selected','true');files.click();expect(page.locator('.vfs-picker')).to_be_visible();assert page.locator('#app-left [role=tab]').count()==3
  page.evaluate("()=>AppUI.createApp({id:'file-video',sidebar:false,content:{render(h){h.textContent='Sidebar opt out';}}})");expect(page.get_by_text('Sidebar opt out',exact=True)).to_be_visible();page.wait_for_timeout(300);assert page.locator('.vfs-picker').count()==0;checks.append('existing single/multiple panes preserved and explicit sidebar:false honored');page.close()

  # Asset completion after a pane is destroyed must not instantiate a provider.
  page=browser.new_page(viewport={'width':1400,'height':950});page.set_default_timeout(20000);page.on('pageerror',lambda e:errors.append(str(e)));assets=[];location_calls=[]
  page.route('**/v1/apps',lambda r:r.fulfill(json={'apps':[{'app_id':'file/video','sidebars_shown':entries}]}));page.route('**/vfs-sidebar.js*',lambda r:assets.append(r));page.on('request',lambda r:location_calls.append(r.url) if r.url.endswith('/file/vfs/locations') else None)
  page.goto(BASE+'/apps/file/video/',wait_until='domcontentloaded');page.wait_for_function('!!document.querySelector("#app-left .ai-app-tab-panel")');page.wait_for_timeout(200);assert assets;page.evaluate('AppUI.destroy()');script=(ROOT/'pylon-client/pages/file/vfs/assets/vfs-sidebar.js').read_text(encoding='utf-8')
  for route in assets:route.fulfill(status=200,content_type='application/javascript',body=script)
  page.wait_for_timeout(300);assert not location_calls and page.locator('.vfs-picker').count()==0
  page.evaluate("()=>AppUI.createApp({id:'file-video',content:{render(h){h.textContent='New owner';}}})");expect(page.locator('.vfs-picker')).to_have_count(1);assert len(location_calls)==1;checks.append('late provider assets never mount into a destroyed owner');page.close();browser.close()
 assert not errors,errors;print(json.dumps({'ok':True,'checks':checks,'source_fixture_bytes_unchanged':True,'browser_errors':errors}))
if __name__=='__main__':main()
