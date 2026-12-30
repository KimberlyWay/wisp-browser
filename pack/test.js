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
const silent = ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (child) => child.exitCode === null && child.signalCode === null;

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
const browsers = ['Google\\Chrome', 'Microsoft\\Edge'];

// Расширение в настоящем браузере спрашивает у помощника отчёт: в нём версии помощника и Xray.
const ask = `new Promise((done) => {
  const port = chrome.runtime.connectNative('com.wisp.browser');
  port.onMessage.addListener((m) => done(m.data?.text || m.error));
  port.onDisconnect.addListener(() => done(chrome.runtime.lastError?.message || 'связь оборвалась'));
  port.postMessage({ id: 1, cmd: 'report' });
  setTimeout(() => done('помощник молчит'), 15000);
})`;
async function openIn(browser, extension) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'wisp-test-'));
  const child = spawn(browser, ['--headless=new', '--remote-debugging-pipe', '--enable-unsafe-extension-debugging', '--no-first-run', '--user-data-dir=' + profile, 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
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
  try {
    const { id: loaded } = await cdp('Extensions.loadUnpacked', { path: extension });
    const { targetId } = await cdp('Target.createTarget', { url: `chrome-extension://${ID}/popup.html` });
    const { sessionId } = await cdp('Target.attachToTarget', { targetId, flatten: true });
    await sleep(1500);
    const { result } = await cdp('Runtime.evaluate', { expression: ask, awaitPromise: true, returnByValue: true }, sessionId);
    return loaded === ID ? String(result.value).split('\n').slice(0, 2).join('; ') : 'другой ID: ' + loaded;
  } finally {
    await cdp('Browser.close').catch(() => {});
    await sleep(1000);
    child.kill();
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch {}
  }
}

(async () => {
  const { version } = require('../extension/manifest.json');
  if (fs.existsSync(app)) throw new Error('Уже установлено: ' + app);
  const run = (file, args = []) => execFileSync(file, [...silent, ...args], { stdio: 'inherit' });

  console.log('Установка');
  run(path.resolve(exe));
  check('файлы на месте', ['node.exe', 'helper.js', 'links.js', 'host.cmd', 'bin/xray.exe', 'bin/geoip.dat', 'bin/geosite.dat', 'extension/manifest.json'].every((f) => fs.existsSync(at(f))));
  check('версия ' + version, JSON.parse(fs.readFileSync(at('extension/manifest.json'), 'utf8')).version === version && fs.readFileSync(at('helper.js'), 'utf8').includes(`VERSION = '${version}'`));
  check('помощник записан в Chrome и Edge', browsers.every(registered));
  if (host === 'com.wisp.browser') {
    for (const [name, file] of [['Chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe'], ['Edge', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe']]) {
      const answer = await openIn(file, at('extension'));
      check(`${name}: ${answer}`, answer.includes('Помощник ' + version) && /Xray \d/.test(answer) && fs.existsSync(at('hwid.txt')));
    }
  }

  console.log('Обновление, программы те же');
  fs.mkdirSync(at('data'), { recursive: true });
  fs.writeFileSync(at('data', 'sub.json'), '{}');
  fs.writeFileSync(at('hwid.txt'), 'test');
  fs.writeFileSync(at('helper.js'), '// старый');
  const forever = 'setInterval(() => {}, 1000)';
  let ours = spawn(at('node.exe'), ['-e', forever]);
  const other = spawn(process.execPath, ['-e', forever]);
  await sleep(500);
  run(path.resolve(exe));
  await sleep(300);
  check('код обновился', fs.readFileSync(at('helper.js'), 'utf8').includes(version));
  check('работающий помощник не остановлен', alive(ours));

  console.log('Обновление с новой программой, помощник работает');
  ours.kill();
  await sleep(500);
  fs.appendFileSync(at('node.exe'), 'x');
  const size = fs.statSync(at('node.exe')).size;
  ours = spawn(at('node.exe'), ['-e', forever]);
  await sleep(700);
  run(path.resolve(exe));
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
