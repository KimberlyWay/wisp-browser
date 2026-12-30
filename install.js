// Для запуска из исходников: регистрирует помощника прямо из этой папки. Людям всё ставит WISP-VPN.exe.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const DIR = __dirname;
const NAME = 'com.wisp.browser';
const { key } = JSON.parse(fs.readFileSync(path.join(DIR, 'extension', 'manifest.json'), 'utf8'));
const id = [...crypto.createHash('sha256').update(Buffer.from(key, 'base64')).digest('hex').slice(0, 32)]
  .map((h) => String.fromCharCode(97 + parseInt(h, 16))).join('');

fs.writeFileSync(path.join(DIR, 'host.cmd'), `@echo off\r\n"${process.execPath}" "%~dp0helper.js"\r\n`);
const manifest = path.join(DIR, `${NAME}.json`);
fs.writeFileSync(manifest, JSON.stringify({
  name: NAME,
  description: 'WISP VPN helper',
  path: path.join(DIR, 'host.cmd'),
  type: 'stdio',
  allowed_origins: [`chrome-extension://${id}/`],
}, null, 2));

for (const browser of ['Google\\Chrome', 'Microsoft\\Edge']) {
  execFileSync('reg', ['add', `HKCU\\Software\\${browser}\\NativeMessagingHosts\\${NAME}`, '/ve', '/d', manifest, '/f'], { stdio: 'ignore' });
}
console.log('Готово. ID расширения: ' + id);
