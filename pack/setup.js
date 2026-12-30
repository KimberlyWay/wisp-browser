// Ставит WISP VPN для текущего пользователя: копирует файлы и регистрирует помощника в Chrome и Edge.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const NAME = 'com.wisp.browser';
const ID = 'gkhdpjmcjlifpkfeldcendmpmfokjhpa';
const TO = path.join(process.env.LOCALAPPDATA, 'WISP-VPN');

const same = (a, b) => fs.existsSync(b) && fs.statSync(a).size === fs.statSync(b).size && fs.readFileSync(a).equals(fs.readFileSync(b));

function copy(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const [a, b] = [path.join(from, entry.name), path.join(to, entry.name)];
    if (entry.isDirectory()) copy(a, b);
    else if (!same(a, b)) fs.copyFileSync(a, b); // подписки и hwid.txt лежат рядом, их не трогаем
  }
}

try {
  copy(__dirname, TO);
} catch (e) {
  if (!['EBUSY', 'EPERM', 'EACCES'].includes(e.code)) throw e;
  console.log('\n  Не получилось обновить файлы: они заняты.\n  Выключите VPN, полностью закройте браузер и запустите install.cmd ещё раз.\n');
  process.exit(1);
}

const manifest = path.join(TO, `${NAME}.json`);
fs.writeFileSync(manifest, JSON.stringify({
  name: NAME, description: 'WISP VPN helper', path: 'host.cmd', type: 'stdio', allowed_origins: [`chrome-extension://${ID}/`],
}, null, 2));
for (const browser of ['Google\\Chrome', 'Microsoft\\Edge']) {
  execFileSync('reg', ['add', `HKCU\\Software\\${browser}\\NativeMessagingHosts\\${NAME}`, '/ve', '/d', manifest, '/f'], { stdio: 'ignore' });
}

const extension = path.join(TO, 'extension');
let copied = true;
try {
  execFileSync('powershell', ['-NoProfile', '-Command', 'Set-Clipboard -Value $env:WISP_PATH'], { env: { ...process.env, WISP_PATH: extension }, stdio: 'ignore' });
} catch { copied = false; }

console.log(`
  Файлы установлены. Осталось добавить расширение в браузер:

  1. В Chrome откройте меню (три точки) - Расширения - Управление расширениями.
  2. Справа вверху включите «Режим разработчика».
  3. Слева вверху нажмите «Загрузить распакованное расширение».
  4. Вставьте в поле «Папка» этот путь${copied ? ' (он уже скопирован, нажмите Ctrl+V)' : ''}:

     ${extension}

     и нажмите «Выбор папки».

  Если WISP VPN уже стоит, ничего добавлять не нужно: просто откройте его окошко.
  Скачанный архив и распакованную папку теперь можно удалить.
`);
