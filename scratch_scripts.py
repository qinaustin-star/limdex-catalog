import re
with open("tinycatsocks _ Roblox Player Profile - Rolimon's_files/player19.js.download", encoding='utf-8') as f:
    code = f.read()

# Find init_control_handlers - this is where tab clicking is wired up
m = re.search(r'init_control_handlers.{0,3000}', code)
if m:
    print(m.group(0)[:3000])
