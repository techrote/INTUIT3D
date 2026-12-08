#!/usr/bin/env python3
"""Actual stock Windows Firefox authoring, downloads, archive reopen and repair.
Selenium is qualification-only. Does not contact any geometry provider or
claim native STEP, owner's hardware, or manual Firefox acceptance.
"""
from __future__ import annotations
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time
import urllib.request

from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys
from selenium.webdriver.common.action_chains import ActionChains
from selenium.webdriver.common.actions.action_builder import ActionBuilder
from selenium.webdriver.support.ui import WebDriverWait, Select
from selenium.webdriver.support import expected_conditions as EC
from selenium.webdriver.firefox.options import Options
from selenium.webdriver.firefox.service import Service

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = "http://127.0.0.1:4174"
assert sys.platform == "win32", "Windows Firefox evidence requires Windows"
assert len(sys.argv) == 2, "usage: qualify-firefox-authoring.py NEW_EVIDENCE_DIR"
OUT = Path(sys.argv[1]).resolve()
OUT.mkdir(parents=True, exist_ok=False)
DOWNLOADS = OUT / "downloads"
DOWNLOADS.mkdir()
record = {"format": "intuit3d.windows-firefox-authoring/v1", "status": "FAILED",
          "source": os.environ.get("GITHUB_SHA"), "nativeGeometryExecuted": False,
          "ownerHardwareQualified": False, "phases": {}}
driver = None
proc = None
sha = lambda b: hashlib.sha256(b).hexdigest()
def now():
    return time.perf_counter()
def testid(value):
    return (By.CSS_SELECTOR, '[data-testid="' + value + '"]')
def wait_for(fn, label):
    return WebDriverWait(driver, 35, poll_frequency=0.15).until(fn, message=label)
def element(value):
    return wait_for(EC.presence_of_element_located(testid(value)), value)
def click(value):
    wait_for(EC.element_to_be_clickable(testid(value)), value).click()
def has_text(value, text):
    return wait_for(EC.text_to_be_present_in_element(testid(value), text), value + ": " + text)
def absent(value):
    return wait_for(lambda d: not d.find_elements(*testid(value)), "absent: " + value)
def revision():
    return element("runtime-revision").get_attribute("textContent")
def fill(value, text):
    e = wait_for(EC.element_to_be_clickable(testid(value)), value)
    e.send_keys(Keys.CONTROL, "a")
    e.send_keys(str(text))
    wait_for(lambda d: d.find_element(*testid(value)).get_attribute("value") == str(text), value + " typed")
def screenshot(name):
    assert driver.save_screenshot(str(OUT / (name + ".png")))
def history_action(name):
    locator = (By.XPATH, '//div[contains(@class,"ribbon-group")]/button[normalize-space(.)="' + name + '"]')
    wait_for(EC.element_to_be_clickable(locator), name).click()
def pointer(x,y):
    pos=driver.execute_script(
        'const s=document.querySelector("[data-testid=runtime-blank-sketch]");'
        'const p=new DOMPoint(arguments[0],120-arguments[1]).matrixTransform(s.getScreenCTM());'
        'return [p.x,p.y,innerWidth,innerHeight]', x,y)
    assert 0<pos[0]<pos[2] and 0<pos[1]<pos[3], pos
    action=ActionBuilder(driver)
    action.pointer_action.move_to_location(round(pos[0]),round(pos[1]))
    action.pointer_action.click()
    action.perform()
def save(name):
    before=set(DOWNLOADS.glob("*.i3d-model.json"))
    click("runtime-save-archive")
    def complete(_):
        found=set(DOWNLOADS.glob("*.i3d-model.json"))-before
        if len(found)==1 and not list(DOWNLOADS.glob("*.part")):
            f=next(iter(found))
            if f.stat().st_size>100:
                try:
                    json.loads(f.read_text(encoding="utf-8"))
                    return f
                except (OSError,ValueError):
                    return False
        return False
    file=wait_for(complete,"actual Firefox filesystem model download")
    dest=OUT/(name+".i3d-model.json")
    shutil.copyfile(file,dest)
    record["phases"][name]={"file":dest.name,"sha256":sha(dest.read_bytes())}
    return dest
def reopen(path):
    picker=driver.find_element(By.CSS_SELECTOR,'input[aria-label="Open INTUIT model archive"]')
    picker.send_keys(str(path))
    click("runtime-import-review-confirm")
    absent("runtime-import-review")
def node_fixture(mode,*paths):
    subprocess.run(["node",str(ROOT/"tooling/cad-negative-archive.mjs"),mode,*map(str,paths)],
                   cwd=ROOT,check=True,timeout=45)
def phase(name,start):
    record["phases"][name]={"elapsedMs":round((now()-start)*1000,2)}
try:
    vite=next(p for p in [ROOT/"node_modules/vite/bin/vite.js",
                          ROOT/"apps/web/node_modules/vite/bin/vite.js"] if p.is_file())
    with (OUT/"vite.log").open("w",encoding="utf-8") as log:
        proc=subprocess.Popen(["node",str(vite),"--host","127.0.0.1","--port","4174","--strictPort"],
                              cwd=ROOT/"apps/web",stdout=log,stderr=subprocess.STDOUT)
        deadline=now()+45
        while now()<deadline:
            assert proc.poll() is None,"Vite exited"
            try:
                with urllib.request.urlopen(ORIGIN,timeout=1) as response:
                    if response.status==200:
                        break
            except OSError:
                time.sleep(.25)
        else:
            raise RuntimeError("Vite startup timed out")
        options=Options()
        options.add_argument("-headless")
        firefox=next((p for p in [Path(os.environ.get("ProgramFiles",r"C:\Program Files"))/"Mozilla Firefox/firefox.exe",
                                  Path(os.environ.get("ProgramFiles(x86)",r"C:\Program Files (x86)"))/"Mozilla Firefox/firefox.exe"]
                      if p.is_file()),None)
        if firefox is None and shutil.which("firefox"):
            firefox=Path(shutil.which("firefox"))
        assert firefox and firefox.is_file(),"stock Firefox binary not installed"
        options.binary_location=str(firefox)
        options.set_preference("browser.download.folderList",2)
        options.set_preference("browser.download.dir",str(DOWNLOADS))
        options.set_preference("browser.download.useDownloadDir",True)
        options.set_preference("browser.download.alwaysOpenPanel",False)
        options.set_preference("browser.helperApps.neverAsk.saveToDisk","application/json,application/octet-stream,text/plain")
        options.set_preference("dom.disable_beforeunload",True)
        gecko=shutil.which("geckodriver")
        service=Service(executable_path=gecko,log_output=str(OUT/"geckodriver.log")) if gecko else Service(log_output=str(OUT/"geckodriver.log"))
        driver=webdriver.Firefox(options=options,service=service)
        driver.set_window_size(1920,1080)
        record["browser"]={"name":driver.capabilities.get("browserName"),
                           "version":driver.capabilities.get("browserVersion"),
                           "geckodriver":driver.capabilities.get("moz:geckodriverVersion"),
                           "binary":str(firefox)}
        assert record["browser"]["name"]=="firefox"
        driver.get(ORIGIN)
        element("runtime-panel")
        record["viewport"]=driver.execute_script("return {width:innerWidth,height:innerHeight,devicePixelRatio}")
        start=now()
        click("runtime-new-empty-sketch")
        click("runtime-import-review-confirm")
        element("runtime-blank-sketch")
        absent("runtime-sketch")
        blank=revision()
        click("runtime-outline-tool")
        for x,y in [(0,0),(120,0),(120,80),(0,80)]:
            pointer(x,y)
        has_text("runtime-contour-vertex-count","4 / 12")
        assert revision()==blank,"pointer draft authored premature journal"
        click("runtime-close-contour")
        element("runtime-sketch")
        assert revision()!=blank
        click("runtime-create-extrusion")
        element("runtime-feature-plate")
        for x in (35,85):
            for field,value in [("x",x),("y",40),("diameter",12)]:
                fill("runtime-new-hole-"+field,value)
            click("runtime-add-hole")
        wait_for(lambda d:"2" in d.find_element(By.CSS_SELECTOR,'[data-testid=runtime-hole-inspector] .section-head').text,"two authored bores")
        click("runtime-create-cut")
        has_text("runtime-feature-cut","pending_exact_provider")
        screenshot("01-pointer-authored-plate")
        phase("fromEmptyPointerAuthoring",start)
        start=now()
        click("runtime-mode-solid")
        grip=element("runtime-thickness-handle")
        assert grip.get_attribute("aria-valuenow")=="8"
        click("runtime-camera-fit")
        ActionChains(driver).send_keys(Keys.TAB).perform()
        assert driver.switch_to.active_element.get_attribute("data-testid")=="runtime-thickness-handle"
        for value in (9,10,11,12):
            ActionChains(driver).send_keys(Keys.ARROW_UP).perform()
            wait_for(lambda d:d.find_element(*testid("runtime-thickness-handle")).get_attribute("aria-valuenow")==str(value),"thickness keyboard edit")
        history_action("Undo")
        wait_for(lambda d:d.find_element(*testid("runtime-thickness-handle")).get_attribute("aria-valuenow")=="11","undo thickness")
        history_action("Redo")
        wait_for(lambda d:d.find_element(*testid("runtime-thickness-handle")).get_attribute("aria-valuenow")=="12","redo thickness")
        initial=save("02-authored-edited")
        node_fixture("--check-ready",initial)
        reopen(initial)
        has_text("runtime-feature-cut","pending_exact_provider")
        assert element("runtime-thickness-handle").get_attribute("aria-valuenow")=="12"
        screenshot("03-file-reopened")
        phase("retrospectiveEditUndoRedoAndReopen",start)
        start=now()
        wrong=OUT/"negative-wrong-body.i3d-model.json"
        node_fixture("--wrong",initial,wrong)
        reopen(wrong)
        has_text("runtime-feature-cut","invalid_feature")
        click("runtime-feature-cut")
        # Syntactically complete but deliberately unpaired UI inputs. No
        # provider request is made; test the readiness gate without a mock.
        fill("runtime-native-url","http://127.0.0.1:1")
        fill("runtime-native-token","0"*64)
        assert not element("runtime-native-build-pinned-evidence").is_enabled(),"invalid cut falsely enables native build"
        has_text("runtime-boundary","Uncut extrusion preview")
        driver.find_element(By.CSS_SELECTOR,'[data-testid=runtime-topology-repair] summary').click()
        Select(element("runtime-cut-repair-target")).select_by_value("body.plate")
        click("runtime-cut-repair-confirm")
        has_text("runtime-feature-cut","pending_exact_provider")
        assert element("runtime-native-build-pinned-evidence").is_enabled(),"repaired cut not ready for provider"
        screenshot("04-explicit-body-repair")
        history_action("Undo")
        has_text("runtime-feature-cut","invalid_feature")
        assert not element("runtime-native-build-pinned-evidence").is_enabled()
        history_action("Redo")
        has_text("runtime-feature-cut","pending_exact_provider")
        final=save("05-repaired")
        node_fixture("--check-ready",final)
        reopen(final)
        has_text("runtime-feature-cut","pending_exact_provider")
        assert element("runtime-native-evidence-zip").is_enabled() is False
        phase("explicitSemanticBodyRepairUndoRedoReopen",start)
        screenshot("06-repaired-reopened")
        record["status"]="WINDOWS_FIREFOX_SOURCE_AUTHORING_PASS"
        print(record["status"])
except Exception as exc:
    record["failure"]=str(exc)
    if driver:
        try:
            screenshot("failure")
        except Exception:
            pass
    raise
finally:
    if driver:
        driver.quit()
    if proc and proc.poll() is None:
        proc.terminate()
        try:
            proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            proc.kill()
    manifest=ROOT/"EVALUATION-MANIFEST.json"
    if manifest.is_file():
        record["extractedManifestSha256"]=sha(manifest.read_bytes())
    (OUT/"qualification.json").write_text(json.dumps(record,indent=2)+"\n",encoding="utf-8")
