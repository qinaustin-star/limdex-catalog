"""Create an unpacked-extension ZIP from an explicit source allowlist."""
from pathlib import Path
import shutil
import zipfile

ROOT=Path(__file__).resolve().parents[1]
FILES=('manifest.json','bridge.js','content.js','deals_uncap.js','profile.js',
       'icon16.png','icon32.png','icon48.png','icon128.png','palette.css',
       'popup.html','popup.css','popup.js','scrollbars.css','Values.txt',
       'rolimons_sync_host.py','install_host.bat','run_host.bat','LICENSE')
out=ROOT/'build/rolimons-extension.zip'
out.parent.mkdir(exist_ok=True)
package=out.parent/'rolimons-extension'
expected=set(FILES)|{'README.txt','ATTRIBUTION.txt'}
if package.exists():
    unexpected=[p for p in package.rglob('*') if p.is_file() and p.relative_to(package).as_posix() not in expected]
    if unexpected:raise RuntimeError('Package folder contains unexpected files; use a clean build directory')
package.mkdir(exist_ok=True)
for name in FILES:
    source=ROOT/name
    if not source.is_file():raise FileNotFoundError(name)
    shutil.copyfile(source,package/name)
shutil.copyfile(ROOT/'docs/attribution.md',package/'ATTRIBUTION.txt')
(package/'README.txt').write_text(
    'Extract into a folder named Rolimons Extension. Open chrome://extensions, '
    'enable Developer mode, then Load unpacked and select that folder.\n'
    'Optional desktop export host setup: https://github.com/qinaustin-star/rolimons-extension\n',encoding='utf-8')
with zipfile.ZipFile(out,'w',compression=zipfile.ZIP_DEFLATED) as archive:
    for name in sorted(expected):archive.write(package/name,name)
print(out.name)
