"""在临时数据库和临时 HTML 上验证三个收费入口及免费的声音当铺。"""
import os
import shutil
import socket
import subprocess
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

app = Path(__file__).resolve().parents[1]
source = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else app / '第三幕快照.html'
with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    root = f'http://127.0.0.1:{port}'
    offline = Path(tmp, 'offline.html')
    env = {**os.environ, 'DALI_PORT':str(port), 'DALI_MODE':'local', 'DALI_HTML':str(source), 'DALI_DB':tmp+'/ui.sqlite'}
    subprocess.run(['node', 'build-offline.mjs', str(source), 'rice-coin.png', str(offline)], cwd=app, env=env, check=True)
    process = subprocess.Popen(['node', 'server.mjs'], cwd=app, env=env, stdout=subprocess.PIPE)
    try:
        assert process.stdout.readline(), '本机服务未启动'
        mac_chrome = Path('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
        chrome = os.getenv('CHROME_BIN') or (str(mac_chrome) if mac_chrome.exists() else shutil.which('google-chrome'))
        browser = pw.chromium.launch(executable_path=chrome, args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        page = browser.new_page(reduced_motion='reduce')
        page.set_default_timeout(15000)
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        gate = page.locator('#rice-gate')

        def enter_paid(name, login=False):
            gate.wait_for()
            assert name in gate.locator('h2').inner_text()
            assert '1 稻米' in gate.locator('#gate-description').inner_text()
            gate.get_by_text('去支付',exact=True).click()
            checkout = page.frame_locator('#rice-gate iframe')
            if login:
                checkout.get_by_text('体验乡建 DAO 账号登录').click()
                checkout.get_by_text('同意登录').click()
            checkout.get_by_text('前往收银台').click()
            checkout.get_by_text('确认模拟付款').click()
            gate.wait_for(state='hidden')

        def forge_free():
            page.locator('#pawnshop').wait_for()
            page.locator('#pawnshop .noise').first.click()
            page.locator('#cast').click()
            page.get_by_role('button',name='分享到乡建广场').click()
            assert 'BPM' in page.locator('#square-dialog textarea').input_value()
            page.keyboard.press('Escape')
            page.locator('#recast').click()
            assert not gate.is_visible()
            page.locator('#pawnshop .noise').first.wait_for()

        page.goto(root+'/#act3',wait_until='domcontentloaded')
        forge_free()
        print('通过：访客进入当铺、铸造、预览分享和再炼',flush=True)
        page.locator('#pawn-home').click()
        first = page.frame_locator('#first iframe')
        first.locator('#scene-area[data-year="2046"] .spot').first.wait_for()
        first.locator('[data-choice="A"]').click()
        assert first.locator('#call-start,#call-shortcut,#call-room,[data-id="canopy_scan"]').count() == 0
        # In the A painting the retired hotspot was over the silversmith's raised hand.
        assert not first.locator('#hotspots .spot').evaluate_all('''spots => spots.some(spot => {
            const x = parseFloat(spot.style.left), y = parseFloat(spot.style.top);
            return x >= 39 && x <= 43 && y >= 44 && y <= 50;
        })'''), '银匠抬手位置仍有热点'
        page.goto(root+'/?test=street#act1',wait_until='domcontentloaded')
        login = first.get_by_role('link', name='账号登录', exact=True)
        assert login.is_visible()
        assert login.get_attribute('href') == '/login'
        first.locator('#enter').click()
        login.wait_for(state='hidden')
        first.get_by_role('button',name='烤乳扇的奶奶，跟她烤一串乳扇').click(timeout=32000)
        gate.get_by_text('暂不进入').click()
        assert not first.locator('#rushan-workshop').is_visible()
        first.locator('#rushan-enter').click()
        enter_paid('烤乳扇',login=True)
        first.locator('#rushan-hand').press('Enter')
        first.locator('#rushan-workshop[data-phase=place]').wait_for()
        first.locator('#rushan-back').click()
        first.locator('[data-index="1"]').first.click()
        first.locator('#dye-shortcut').click()
        enter_paid('扎染')
        first.locator('#dye-loading').wait_for(state='hidden')
        first.locator('#dye-back').click()
        first.locator('#dye-stall').click()
        gate.get_by_text('暂不进入').click()
        print('通过：烤乳扇和扎染的入场、付款、取消',flush=True)
        page.goto(root+'/?test=mix#act2',wait_until='domcontentloaded')
        enter_paid('大集混音台')
        page.locator('#cards .card').first.click()
        page.wait_for_function("engine.ctx?.state === 'running' && state.playing && state.active.size > 0")
        assert not gate.is_visible()
        page.locator('#mint').click()
        forge_free()
        page.goto(root+'/?test=again#act2',wait_until='domcontentloaded')
        gate.wait_for()
        assert '大集混音台' in gate.locator('h2').inner_text()
        print('通过：混音台单次入场、音频引擎运行、从混音台免费去当铺、再次入场须付款',flush=True)
        page.goto(offline.as_uri()+'#act2',wait_until='domcontentloaded')
        purse = page.locator('#rice-file-gate')
        purse.wait_for()
        assert '余额 10 枚' in purse.inner_text()
        purse.locator('#rice-file-pay').click()
        page.locator('#cards .card').first.click()
        page.locator('#mint').click()
        forge_free()
        assert not purse.is_visible()
        assert page.locator('#dali-user-link, #dali-login-options').count() == 0
        assert page.locator('#square-dialog a').first.get_attribute('href') == 'https://xjdao.net/compose'
        assert '余额 9 枚' in page.locator('#rice-file-balance').text_content()
        page.reload(wait_until='domcontentloaded')
        purse.wait_for()
        assert '余额 10 枚' in purse.inner_text()
        assert not errors,errors
        print('通过：独立试玩版 10 → 9，当铺免费再炼后仍为 9，刷新恢复 10',flush=True)
        browser.close()
    finally:
        process.terminate()
        process.wait(timeout=5)
