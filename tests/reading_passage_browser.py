"""Run against a disposable local candidate. Requires Playwright and Chromium."""
import argparse
import json
import os
import re
import shutil
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
PACKS = json.loads((ROOT / "public/lexa-reading-packs.json").read_text())
def check(browser, url, code, width):
    context = browser.new_context(viewport={"width":width, "height":810})
    context.route(re.compile(r"^https?://(?!127\.0\.0\.1[:/])"),lambda route: route.abort())
    page=context.new_page()
    errors=[]
    page.on("pageerror",lambda exc:errors.append(str(exc)))
    page.set_default_timeout(6000)
    pack=PACKS[code]
    def click(name):
        page.locator('[data-reading="'+name+'"]').click()
    def menu():
        click("menu")
        page.locator("#reading-language").select_option(code)
    def records():
        return page.evaluate("""async()=>{const d=await new Promise((ok,no)=>{const q=indexedDB.open('nabu-lexa-reading-checks');q.onsuccess=()=>ok(q.result);q.onerror=no});const rows=await new Promise(ok=>{const q=d.transaction('attempts').objectStore('attempts').getAll();q.onsuccess=()=>ok(q.result)});d.close();return rows.sort((a,b)=>a.opened-b.opened)}""")
    try:
        page.goto(url+'/lexa',wait_until='domcontentloaded')
        page.evaluate("window.NabuLexa.ready")
        menu();click('open')
        target=page.locator('#sheet [data-n]').filter(has_text=re.compile('^'+re.escape(pack['word'])+'$'))
        assert target.count()==2, (code,page.locator('#sheet').inner_text())
        target.nth(1).click()
        before=page.evaluate('NabuLexa.selection()')
        click('guided');click('answer-house');click('retry');click('answer-book');click('close')
        page.locator("#sheet .t.hit:focus").wait_for()
        assert before==page.evaluate('NabuLexa.selection()')
        assert target.nth(1).evaluate('e=>e===document.activeElement')
        page.locator('[data-act="library"]').first.click()
        menu();click('fresh');click('answer-book');click('close')
        page.locator("#sheet .t.hit:focus").wait_for()
        a,b=records()
        assert [r['correct'] for r in a['responses']]==[False,True]
        assert all(not r['independent'] for r in a['responses'])
        assert b['responses'][0]['independent'] and b['responses'][0]['correct']
        assert a['origin']['scalarStart']==pack['line'].rindex(pack['word']) and a['origin']==b['origin']
        assert all(not row['assessmentEvidenceCreated'] for row in [a,b])
        page.locator('[data-act="library"]').first.click()
        menu();click('fresh');click('hint');click('answer-book');click('close')
        page.locator("#sheet .t.hit:focus").wait_for()
        assert 'previously-presented' in records()[-1]['responses'][0]['assistance']
        click('guided');click('skip')
        page.locator("#sheet .t.hit:focus").wait_for()
        assert records()[-1]['closed']=='skipped' and records()[-1]['responses']==[]
        click('guided')
        page.wait_for_selector("dialog[open]")
        page.reload(wait_until='domcontentloaded')
        page.locator("#sheet .t.hit:focus").wait_for()
        assert before==page.evaluate('NabuLexa.selection()')
        assert records()[-1]['closed']=='interrupted'
        # Use the retained vocabulary bank and a whole-expression dialogue via the same UI.
        page.locator('[data-act="library"]').first.click()
        menu()
        page.locator('#reading-kind').select_option('words')
        page.locator('#reading-search').fill('000-never-a-term')
        assert page.locator('[data-reading="open"]').is_disabled()
        page.locator('#reading-search').fill('')
        assert len(page.locator('#reading-item option').all())==900
        page.locator('#reading-item').select_option('food.bread')
        click('open')
        page.locator('#sheet .t').first.click()
        click('guided');click('answer-food.bread');click('close')
        page.locator('#sheet .t.hit:focus').wait_for()
        assert records()[-1]['responses'][0]['correct'] and not records()[-1]['responses'][0]['independent']
        page.locator('[data-act="library"]').first.click()
        menu()
        page.locator('#reading-item').select_option('phrases.good_morning')
        click('open')
        tokens=page.locator('#sheet .t')
        for i in range(tokens.count()):
            tokens.nth(i).click()
            if page.locator('[data-reading="guided"]').count():break
        click('guided')
        stimulus=page.locator('dialog[open] p[lang]').first
        assert stimulus.evaluate('e=>getComputedStyle(e).direction')==('rtl' if code=='ar' else 'ltr')
        assert stimulus.inner_text()==page.evaluate('NabuLexa.source().text')
        click('hint');click('close')
        page.locator('#sheet .t.hit:focus').wait_for()
        assert records()[-1]['mode']=='self-review' and records()[-1]['responses']==[]
        page.locator('[data-act="library"]').first.click()
        menu();click('history')
        page.get_by_role('heading',name='Practice history').wait_for()
        assert 'first response without help' in page.locator('#nabu-dialog').inner_text()
        assert not errors,errors
        return {"language":code,"width":width,"selected":before,"scalarStart":a['origin']['scalarStart'],"assisted":a['responses'][0],"fresh":b['responses'][0]}
    finally:context.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--url',default='http://127.0.0.1:18367')
    parser.add_argument('--language',action='append')
    args=parser.parse_args()
    with sync_playwright() as api:
        browser=api.chromium.launch(executable_path=os.environ.get('NABU_TEST_CHROMIUM') or shutil.which('chromium'),args=['--no-sandbox'])
        for width in [1280,390]:
            for code in args.language or PACKS:
                print(json.dumps(check(browser,args.url,code,width),ensure_ascii=False),flush=True)
        browser.close()
