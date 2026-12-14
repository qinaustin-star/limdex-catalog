"""Capture this UI offline with synthetic examples; no live actions."""
from pathlib import Path
from copy import deepcopy
from urllib.parse import urlsplit
import hashlib
import json
import io
import os
import shutil
import subprocess
import sys
import tempfile
from datetime import date
from PIL import Image, ImageDraw, ImageFont
ROOT=Path(__file__).resolve().parents[1]
OUT=Path(os.environ.get('SCREENSHOT_OUTPUT',str(ROOT/'docs/screenshots')))
OUT.mkdir(parents=True,exist_ok=True)

hashes={}

def save(page,name,clip=None):
    page.evaluate('document.fonts.ready')
    page.evaluate('Promise.all([...document.images].filter(i=>i.offsetWidth).map(i=>i.decode()))')
    page.evaluate('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
    png=page.screenshot(animations='disabled',**({'clip':clip} if clip else {}))
    im=Image.open(io.BytesIO(png)).convert('RGB')
    width=max(im.width,680)
    result=Image.new('RGB',(width,im.height+44),'#1a1a1c')
    result.paste(im,((width-im.width)//2,0))
    draw=ImageDraw.Draw(result)
    try: font=ImageFont.truetype('segoeui.ttf',14)
    except OSError: font=ImageFont.load_default()
    draw.text((16,im.height+12),'Example data | Offline UI preview | Captured '+date.today().isoformat(),fill='#c6c6cc',font=font)
    result.save(OUT/name,optimize=True)
    hashes[name]=hashlib.sha256((OUT/name).read_bytes()).hexdigest()
    print(name,result.size,flush=True)

def extension():
    from playwright.sync_api import sync_playwright
    root=Path.cwd()
    with sync_playwright() as pw:
        browser=pw.chromium.launch()
        p=browser.new_page(viewport={'width':680,'height':750},color_scheme='dark')
        p.add_init_script("""(()=>{const data={rcfDefaultTiersLoaded:true,rcfDropCfg:{max_value_threshold:100000,price_ranges:[{low:0,high:5000,tol:50},{low:5001,high:20000,tol:100},{low:20001,high:100000,tol:200}],tiers:[1000,2500,5000,10000,25000,50000,100000],whitelist:[]}};window.chrome={runtime:{lastError:null,getURL:p=>'http://extension.test/'+p,sendNativeMessage:(_host,_data,cb)=>cb({ok:true,count:5})},tabs:{query:async()=>[{id:1,url:'https://www.rolimons.com/catalog'}],sendMessage:(_id,_msg,cb)=>cb({ids:[101,202,303,404,505],filters:null})},storage:{local:{get:(_keys,cb)=>{if(cb)cb({...data});return Promise.resolve({...data})},set:async obj=>Object.assign(data,obj)}}};})();""")
        def serve(route):
            url=urlsplit(route.request.url)
            if url.hostname!='extension.test':return route.abort()
            file=root/url.path.lstrip('/')
            if not file.is_file():return route.fulfill(status=404,body='')
            mime={'.html':'text/html','.css':'text/css','.js':'text/javascript','.txt':'text/plain','.png':'image/png'}.get(file.suffix,'application/octet-stream')
            route.fulfill(body=file.read_bytes(),content_type=mime)
        p.route('**/*',serve)
        p.goto('http://extension.test/popup.html')
        p.wait_for_function("document.querySelector('#status-text').textContent==='5 IDs ready.'")
        save(p,'popup.png',clip={'x':0,'y':0,'width':320,'height':round(p.locator('body').bounding_box()['height'])})
        p.locator('[data-value="custom"]').click()
        p.locator('#custom-divider').fill(', ')
        p.locator('#custom-divider').blur()
        save(p,'comma-list.png',clip={'x':0,'y':0,'width':320,'height':round(p.locator('body').bounding_box()['height'])})
        p.get_by_role('button',name='Drop Detection settings',exact=True).click()
        p.locator('#set-tiers').wait_for(state='visible')
        p.wait_for_function("document.querySelector('#set-tiers').value.length>0")
        save(p,'drop-settings.png',clip={'x':0,'y':0,'width':320,'height':round(p.locator('body').bounding_box()['height'])})
        # Only the host layout is stubbed. Render the real content script's panel.
        p.route("http://extension.test/fixture", lambda r: r.fulfill(
            content_type="text/html", body="""<!doctype html><meta charset=utf-8>
            <style>body{background:#1a1a1c;color:white;font:14px sans-serif}
            .d-flex,.filter-range-pair{display:flex;gap:8px}.flex-wrap{flex-wrap:wrap}
            .justify-content-between{justify-content:space-between}#custom-filters{padding:16px;width:540px}
            .filter-range-pair{margin:6px}button,input{background:#202428;color:white;border:1px solid #68717a;padding:6px}
            input{margin-top:6px;width:104px}button{background:#1465d8}</style>
            <nav class="navbar" style="position:relative;height:48px"></nav><div class=filter_control_grid></div><div id=range-filters></div>
            <script>window.item_details={};window.filter_control_handler=()=>{};</script>
            <script src="content.js"></script>"""))
        p.goto("http://extension.test/fixture")
        p.locator("#filter-sellers-min").fill("3")
        p.locator("#filter-price-premium-max").fill("15")
        p.locator("#filter-price-premium-max").blur()
        panel=p.locator("#custom-filters")
        panel.scroll_into_view_if_needed()
        save(p, "filters.png", clip=panel.bounding_box())
        browser.close()


if '--worker' in sys.argv:
    sys.path.insert(0,str(Path.cwd()))
    extension()
    manifest = {'capture_date':date.today().isoformat(), 'mode':'offline synthetic data','sha256':hashes}
    (OUT/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n',encoding='utf8')
else:
    with tempfile.TemporaryDirectory(prefix='offline-ui-') as tmp:
        target=Path(tmp)/ROOT.name
        shutil.copytree(ROOT,target,ignore=shutil.ignore_patterns('.git','data','build','dist','.venv','__pycache__'))
        env=os.environ.copy()
        env.pop('GH_TOKEN',None);env.pop('GITHUB_TOKEN',None)
        env['SCREENSHOT_OUTPUT']=str(OUT)
        subprocess.run([sys.executable,str(target/'tools/capture_screenshots.py'),'--worker'],cwd=target,env=env,check=True)
