// Проверяет установщик по-настоящему: node pack/test.js WISP-VPN.exe. Ставит, запускает в Chrome, обновляет, удаляет.
// Только для чистой системы. Рядом с рабочей копией: собрать с /DDir и /DHost и передать их вторым и третьим аргументом.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const [exe, dir = 'WISP-VPN', host = 'com.wisp.browser'] = process.argv.slice(2);
const app = path.join(process.env.LOCALAPPDATA, dir);
const at = (...p) => path.join(app, ...p);
const ID = 'gkhdpjmcjlifpkfeldcendmpmfokjhpa';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const browsers = ['Google\\Chrome', 'Microsoft\\Edge'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (child) => child.exitCode === null && child.signalCode === null;
const run = (file) => execFileSync(file, ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART'], { stdio: 'inherit' });

let failed = 0;
function check(name, ok) {
  console.log((ok ? '  да   ' : '  НЕТ  ') + name);
  if (!ok) failed++;
}

function registered(browser) {
  try {
    return execFileSync('reg', ['query', `HKCU\\Software\\${browser}\\NativeMessagingHosts\\${host}`, '/ve'], { encoding: 'utf8', stdio: 'pipe' }).includes(at(host + '.json'));
  } catch { return false; }
}

function diskVersion() {
  try { return JSON.parse(fs.readFileSync(at('extension/manifest.json'), 'utf8')).version; } catch { return ''; }
}

// ---------- настоящий браузер без окна, во временном профиле и с нашим расширением ----------

async function browse(file, work) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'wisp-test-'));
  const child = spawn(file, ['--headless=new', '--remote-debugging-pipe', '--enable-unsafe-extension-debugging', '--no-first-run', '--user-data-dir=' + profile, 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const wait = new Map();
  let buffer = '', id = 0;
  child.stdio[4].on('data', (d) => {
    buffer += d;
    for (let i; (i = buffer.indexOf('\0')) >= 0; buffer = buffer.slice(i + 1)) {
      const m = JSON.parse(buffer.slice(0, i));
      wait.get(m.id)?.(m);
    }
  });
  const cdp = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    wait.set(++id, (m) => (m.error ? reject(new Error(m.error.message)) : resolve(m.result)));
    child.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
  });
  const page = async (url, code) => {
    const { targetId } = await cdp('Target.createTarget', { url });
    const { sessionId } = await cdp('Target.attachToTarget', { targetId, flatten: true });
    const evaluate = (expression) => cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
    // Ждём саму страницу, а не время: Edge ещё и переходит с chrome:// на edge://.
    const ready = url.startsWith('chrome://') ? '!!chrome.developerPrivate?.updateProfileConfiguration' : "location.href !== 'about:blank' && document.readyState === 'complete'";
    for (let i = 0; i < 60; i++) {
      const answer = await evaluate(ready).catch(() => null);
      if (answer?.result.value === true) break;
      await sleep(250);
    }
    await sleep(1000);
    const { result, exceptionDetails } = await evaluate(`(async () => { ${code} })()`);
    await cdp('Target.closeTarget', { targetId }).catch(() => {});
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || 'ошибка на странице');
    return result.value;
  };
  try {
    const loaded = await cdp('Extensions.loadUnpacked', { path: at('extension') });
    if (loaded.id !== ID) throw new Error('другой ID: ' + loaded.id);
    // Без режима разработчика браузер не перезапускает такие расширения.
    await page('chrome://extensions', 'await chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true });');
    return await work((code) => page(`chrome-extension://${ID}/popup.html`, code));
  } finally {
    await cdp('Browser.close').catch(() => {});
    await sleep(1000);
    child.kill();
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch {}
  }
}

// Отчёт для поддержки собирает помощник: в нём его версия и версия Xray.
const REPORT = `
  const { data, error } = await chrome.runtime.sendMessage({ cmd: 'report' });
  return data || error || 'пусто';`;
const short = (text) => text.split('\n').filter((line) => /^(Помощник|Xray)/.test(line)).join('; ') || text;

// После перезапуска с включённой защитой сайты не должны открываться мимо VPN.
async function guarded(popup) {
  const sub = { id: 'abcdef123456', url: 'https://example.invalid/', name: 'Проверка', servers: ['Нет'], notes: {}, params: {}, updated: Date.now() };
  await popup(`
    await chrome.storage.local.set({ subs: [${JSON.stringify(sub)}], selected: { sub: '${sub.id}', name: 'Нет' }, on: true, chosen: { guard: true, notify: false } });
    chrome.runtime.reload();`).catch(() => {}); // страница закрывается вместе с расширением
  await sleep(1500);
  const value = await popup('return JSON.stringify((await chrome.proxy.settings.get({})).value);');
  check('после перезапуска сайты закрыты, пока VPN не вернётся', value.includes('"port":9'));
}

// «Состаренная» копия сама находит последний выпуск на GitHub, скачивает, ставит и перезапускается.
// node.exe тоже чужой, поэтому установщику приходится остановить помощника на ходу.
async function selfUpdate() {
  const manifest = fs.readFileSync(at('extension/manifest.json'), 'utf8');
  fs.writeFileSync(at('extension/manifest.json'), manifest.replace(/"version": "[^"]+"/, '"version": "0.4.0"'));
  fs.appendFileSync(at('node.exe'), 'x');
  const size = fs.statSync(at('node.exe')).size;
  await browse(CHROME, async (popup) => {
    const found = await popup(`
      const { state, error } = await chrome.runtime.sendMessage({ cmd: 'look' });
      return error || state.update?.version || 'ничего';`);
    check('нашло выпуск ' + found, /^\d+\.\d+\.\d+$/.test(found));
    await popup("chrome.runtime.sendMessage({ cmd: 'upgrade' }).catch(() => {});");
    for (let i = 0; i < 90 && diskVersion() !== found; i++) await sleep(1000);
    await sleep(4000);
    check('поставило его', diskVersion() === found && fs.statSync(at('node.exe')).size === size - 1 && browsers.every(registered));
    const now = await popup('return chrome.runtime.getManifest().version;').catch((e) => e.message);
    check('перезапустилось, теперь версия ' + now, now === found);
    const answer = await popup(REPORT).catch((e) => e.message);
    check(short(answer), answer.includes('Помощник ' + found));
  });
}

(async () => {
  const { version } = require('../extension/manifest.json');
  const setup = path.resolve(exe);
  if (fs.existsSync(app)) throw new Error('Уже установлено: ' + app);

  console.log('Установка');
  run(setup);
  check('файлы на месте', ['node.exe', 'helper.js', 'links.js', 'update.js', 'mihomo.js', 'host.cmd', 'bin/xray.exe', 'bin/geoip.dat', 'bin/geosite.dat', 'extension/popup.html'].every((f) => fs.existsSync(at(f))));
  check('версия ' + version, diskVersion() === version && fs.readFileSync(at('helper.js'), 'utf8').includes(`VERSION = '${version}'`));
  check('помощник записан в Chrome и Edge', browsers.every(registered));

  if (host === 'com.wisp.browser') {
    for (const [name, file] of [['Chrome', CHROME], ['Edge', EDGE]]) {
      await browse(file, async (popup) => {
        const answer = await popup(REPORT);
        check(`${name}: ${short(answer)}`, answer.includes('Помощник ' + version) && /Xray \d/.test(answer) && fs.existsSync(at('hwid.txt')));
        if (file === CHROME) await guarded(popup);
      }).catch((e) => check(`${name}: ${e.message}`, false));
    }
    console.log('Самообновление с GitHub');
    await selfUpdate().catch((e) => check(e.message, false));
  }

  console.log('Обновление, программы те же');
  fs.mkdirSync(at('data'), { recursive: true });
  fs.writeFileSync(at('data', 'sub.json'), '{}');
  fs.writeFileSync(at('hwid.txt'), 'test');
  fs.writeFileSync(at('helper.js'), '// старый');
  const forever = 'setInterval(() => {}, 1000)';
  run(setup); // если версия Node в выпуске другая, дальше уже своя
  fs.writeFileSync(at('helper.js'), '// старый');
  let ours = spawn(at('node.exe'), ['-e', forever]);
  const other = spawn(process.execPath, ['-e', forever]);
  await sleep(500);
  run(setup);
  await sleep(300);
  check('код обновился', fs.readFileSync(at('helper.js'), 'utf8').includes(version) && diskVersion() === version);
  check('работающий помощник не остановлен', alive(ours));

  console.log('Обновление с новой программой, помощник работает');
  ours.kill();
  await sleep(500);
  fs.appendFileSync(at('node.exe'), 'x');
  const size = fs.statSync(at('node.exe')).size;
  ours = spawn(at('node.exe'), ['-e', forever]);
  await sleep(700);
  run(setup);
  await sleep(300);
  check('наш процесс остановлен', !alive(ours));
  check('чужой node.exe не тронут', alive(other));
  check('программа заменена', fs.statSync(at('node.exe')).size === size - 1);
  check('помощник записан снова', browsers.every(registered));
  check('подписки и номер устройства на месте', fs.readFileSync(at('data', 'sub.json'), 'utf8') === '{}' && fs.readFileSync(at('hwid.txt'), 'utf8') === 'test');

  console.log('Удаление, помощник работает');
  ours = spawn(at('node.exe'), ['-e', forever]);
  await sleep(700);
  run(at('unins000.exe'));
  for (let i = 0; i < 20 && fs.existsSync(app); i++) await sleep(500);
  check('папки нет', !fs.existsSync(app));
  check('записей о помощнике нет', !browsers.some(registered));
  check('чужой node.exe не тронут', alive(other));
  other.kill();

  console.log(failed ? 'Не прошло: ' + failed : 'Всё прошло');
  process.exit(failed ? 1 : 0);
})();
