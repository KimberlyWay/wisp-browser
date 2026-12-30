// Собирает чистый архив для раздачи: node pack/pack.js <куда.zip>. Берёт только перечисленное, доступы сюда не попадают.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const out = path.resolve(process.argv[2]);
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'wisp-pack-'));
const top = path.join(temp, 'WISP-VPN');
const app = path.join(top, 'app');

fs.mkdirSync(path.join(app, 'bin'), { recursive: true });
for (const f of ['install.cmd', 'uninstall.cmd', 'Инструкция.txt']) fs.copyFileSync(path.join(__dirname, f), path.join(top, f));
for (const f of ['setup.js', 'host.cmd']) fs.copyFileSync(path.join(__dirname, f), path.join(app, f));
for (const f of ['helper.js', 'links.js']) fs.copyFileSync(path.join(ROOT, f), path.join(app, f));
for (const f of ['xray.exe', 'geoip.dat', 'geosite.dat', 'LICENSE']) fs.copyFileSync(path.join(ROOT, 'bin', f), path.join(app, 'bin', f));
fs.cpSync(path.join(ROOT, 'extension'), path.join(app, 'extension'), { recursive: true });
fs.copyFileSync(process.execPath, path.join(app, 'node.exe'));
fs.copyFileSync(path.join(ROOT, 'LICENSE'), path.join(top, 'LICENSE.txt'));
const nodeLicense = path.join(path.dirname(process.execPath), 'LICENSE');
if (fs.existsSync(nodeLicense)) fs.copyFileSync(nodeLicense, path.join(app, 'node-LICENSE.txt'));

fs.rmSync(out, { force: true });
execFileSync('C:/Windows/System32/tar.exe', ['--options', 'hdrcharset=UTF-8', '-a', '-c', '-f', out, '-C', temp, 'WISP-VPN'], { stdio: 'inherit' });
fs.rmSync(temp, { recursive: true });
console.log(out, Math.round(fs.statSync(out).size / 2 ** 20) + ' МБ');
