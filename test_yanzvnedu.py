import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
E2E_HTML = ROOT / "test_yanzvnedu_e2e.html"

CHROME_PATHS = [
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
]

chrome = next((p for p in CHROME_PATHS if os.path.exists(p)), None)
if not chrome:
    print("❌ Chrome/Edge not found!")
    sys.exit(1)

bundles = ["YANZVNEDU.js"]
if (ROOT / "yanzvneduCoKey.js").exists():
    bundles.append("yanzvneduCoKey.js")

for bundle in bundles:
    print(f"Running YANZVNEDU E2E Suite [{bundle}] via headless Chrome...")
    url = E2E_HTML.resolve().as_uri() + f"?bundle={bundle}"
    cmd = [chrome, "--headless=new", "--disable-gpu", "--allow-file-access-from-files", "--virtual-time-budget=20000", "--dump-dom", url]
    res = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=45)
    dom = res.stdout or ""
    if "<title>YANZVNEDU_E2E_PASSED</title>" in dom:
        start = dom.find('<div id="log"')
        end = dom.find('</div>', start)
        print(f"✅ TEST SUCCESS [{bundle}]: YANZVNEDU E2E suite PASSED!")
        if start >= 0 and end > start:
            print(dom[start:end + 6])
    else:
        print(f"❌ TEST FAILED [{bundle}]!")
        start = dom.find('<div id="log"')
        end = dom.find('</div>', start)
        if start >= 0 and end > start:
            print(dom[start:end + 6])
        else:
            print(dom[:2000])
        sys.exit(1)

sys.exit(0)
