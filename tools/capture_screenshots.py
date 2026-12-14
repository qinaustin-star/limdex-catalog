"""Capture this UI offline with synthetic examples; no live actions."""
from pathlib import Path
from copy import deepcopy
from urllib.parse import urlsplit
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

def save(page,name,clip=None):
    page.evaluate('document.fonts.ready')
    page.evaluate('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
    png=page.screenshot(animations='disabled',**({'clip':clip} if clip else {}))
    im=Image.open(io.BytesIO(png)).convert('RGB')
    width=max(im.width,680)
    result=Image.new('RGB',(width,im.height+44),'#1a1a1c')
    result.paste(im,((width-im.width)//2,0))
    draw=ImageDraw.Draw(result)
    try: font=ImageFont.truetype('C:/Windows/Fonts/segoeui.ttf',14)
    except OSError: font=ImageFont.load_default()
    draw.text((16,im.height+12),'Example data | Offline UI preview | Captured '+date.today().isoformat(),fill='#c6c6cc',font=font)
    result.save(OUT/name,optimize=True)
    print(name,result.size,flush=True)

def mock_art(page):
    # Original geometric illustration, solely for screenshot fixture thumbnails.
    svg='''<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128"><rect width="128" height="128" rx="24" fill="#182338"/><path d="M22 40L43 57L64 30L85 57L106 40L94 91H34Z" fill="#9abdfa"/><path d="M34 91H94V100H34Z" fill="#e8c871"/><circle cx="64" cy="67" r="8" fill="#e8c871"/></svg>'''
    page.route('**/static/item-badges/rare.png',lambda r:r.fulfill(body=svg,content_type='image/svg+xml'))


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
            mime={'.html':'text/html','.css':'text/css','.js':'text/javascript','.txt':'text/plain'}.get(file.suffix,'application/octet-stream')
            route.fulfill(body=file.read_bytes(),content_type=mime)
        p.route('**/*',serve)
        p.goto('http://extension.test/popup.html')
        p.wait_for_function("document.querySelector('#status-text').textContent==='5 IDs ready.'")
        save(p,'popup.png',clip={'x':0,'y':0,'width':320,'height':round(p.locator('body').bounding_box()['height'])})
        p.get_by_role('button',name='Drop Detection settings',exact=True).click()
        p.locator('#set-tiers').wait_for(state='visible')
        p.wait_for_function("document.querySelector('#set-tiers').value.length>0")
        save(p,'drop-settings.png',clip={'x':0,'y':0,'width':320,'height':round(p.locator('body').bounding_box()['height'])})
        browser.close()


if '--worker' in sys.argv:
    sys.path.insert(0,str(Path.cwd()))
    extension()
else:
    with tempfile.TemporaryDirectory(prefix='offline-ui-') as tmp:
        target=Path(tmp)/ROOT.name
        shutil.copytree(ROOT,target,ignore=shutil.ignore_patterns('.git','data','build','dist','.venv','__pycache__'))
        env=os.environ.copy()
        env.pop('GH_TOKEN',None);env.pop('GITHUB_TOKEN',None)
        env['SCREENSHOT_OUTPUT']=str(OUT)
        subprocess.run([sys.executable,str(target/'tools/capture_screenshots.py'),'--worker'],cwd=target,env=env,check=True)
