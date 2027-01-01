// Обновление с GitHub: узнаёт последнюю версию, скачивает её установщик, сверяет сумму и запускает без окна.
const fs = require('fs');
const path = require('path');
const tls = require('tls');
const https = require('https');
const crypto = require('crypto');
const { spawn } = require('child_process');

const RELEASES = 'https://github.com/KimberlyWay/wisp-browser/releases';
const FILE = 'WISP-VPN.exe';
const QUIET = 20000; // столько ждём, если данные перестали идти

module.exports = (dir, dial) => {
  const folder = path.join(dir, 'update');
  const installed = fs.existsSync(path.join(dir, 'unins000.exe')); // из исходников само не обновляется

  // Скачанное в прошлый раз. Свежее не трогаем: его может ставить или качать соседний браузер.
  try {
    for (const name of fs.readdirSync(folder)) {
      const file = path.join(folder, name);
      if (Date.now() - fs.statSync(file).mtimeMs > 10 * 60000) fs.rmSync(file);
    }
  } catch {}

  // port — вход включённого VPN, если идти через него.
  async function request(url, port) {
    const { hostname } = new URL(url);
    const options = { headers: { 'user-agent': 'wisp-browser' }, timeout: QUIET };
    if (port) {
      const socket = dial(port, hostname, 443);
      await socket.ready;
      options.agent = false;
      options.createConnection = () => tls.connect({ socket, servername: hostname });
    }
    return new Promise((done, fail) => {
      const req = https.get(url, options, done);
      req.on('timeout', () => req.destroy(new Error('данные не идут')));
      req.on('error', fail);
    });
  }

  async function open(url, port) {
    for (let hop = 0; hop < 5; hop++) {
      const res = await request(url, port);
      if (res.statusCode === 200) return res;
      res.resume();
      if (!res.headers.location) throw new Error('GitHub ответил ' + res.statusCode);
      url = new URL(res.headers.location, url).href;
      if (!url.startsWith('https://')) throw new Error('небезопасный адрес');
    }
    throw new Error('слишком много переходов');
  }

  // Сначала напрямую: так не тратится трафик подписки. Не вышло — через VPN.
  async function either(port, work) {
    try {
      return await work();
    } catch (e) {
      if (!port) throw e;
      return work(port);
    }
  }

  async function latest(port) {
    if (!installed) throw new Error('Эта копия запущена из исходников и сама не обновляется');
    return either(port, async (via) => {
      const res = await request(RELEASES + '/latest', via);
      res.resume();
      const version = res.headers.location?.match(/\/tag\/v(\d+\.\d+\.\d+)$/)?.[1];
      if (!version) throw new Error('непонятный ответ');
      return { version };
    }).catch(() => { throw new Error('GitHub не отвечает, версию не узнать'); });
  }

  // Скачивает файл и сверяет сумму. Не совпала — файла не будет.
  async function save(url, file, expected, via, progress) {
    try {
      const res = await open(url, via);
      const total = Number(res.headers['content-length']) || 0;
      const hash = crypto.createHash('sha256');
      const out = fs.openSync(file, 'w');
      let size = 0, shown = -1;
      try {
        for await (const part of res) {
          fs.writeSync(out, part);
          hash.update(part);
          size += part.length;
          const percent = total ? Math.floor((size / total) * 100) : 0;
          if (percent !== shown) progress(shown = percent);
        }
      } finally {
        fs.closeSync(out);
      }
      if (hash.digest('hex') !== expected) throw new Error('файл повреждён');
    } catch (e) {
      fs.rmSync(file, { force: true });
      throw e;
    }
  }

  const fetchFile = (url, file, expected, port, progress) => either(port, (via) => save(url, file, expected, via, progress));

  async function get(version, port, progress) {
    if (!installed || !/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Нечего обновлять');
    const base = `${RELEASES}/download/v${version}/${FILE}`;
    const file = path.join(folder, `${version}-${process.pid}.exe`);
    fs.mkdirSync(folder, { recursive: true });
    await either(port, async (via) => {
      let text = '';
      for await (const part of await open(base + '.sha256', via)) text += part;
      const expected = text.match(/^[0-9a-f]{64}(?=\s)/)?.[0];
      if (!expected) throw new Error('нет контрольной суммы');
      await save(base, file, expected, via, progress);
    }).catch((e) => { throw new Error('Обновление не скачалось: ' + e.message); });
    return { file };
  }

  // Если меняются Node или Xray, установщик остановит и нас. Поэтому он запускается отдельно.
  function install(version) {
    const file = path.join(folder, `${version}-${process.pid}.exe`);
    return new Promise((done, fail) => {
      const child = spawn(file, ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART'], { detached: true, stdio: 'ignore', windowsHide: true });
      child.on('error', () => fail(new Error('Windows не дала запустить установщик')));
      child.on('exit', (code) => {
        if (code === 0) return done();
        fail(new Error(code === 20 ? 'Антивирус не даёт запустить файлы WISP VPN' : `Установщик остановился, код ${code}`));
      });
      child.unref();
    });
  }

  return { latest, get, install, fetchFile };
};
