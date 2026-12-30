// Собирает установщик: node pack/build.js [папка]. Берёт только перечисленное в installer.iss, доступы сюда не попадают.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const INNO = '6.7.4';
const SHA256 = 'a549929319f9120716677c685535ca4671e4b937b5fdc87e2585f32d8eb30e8c';
const bin = path.join(__dirname, '..', 'bin');
const inno = path.join(bin, 'inno-' + INNO);
const { version } = require('../extension/manifest.json');

// Inno Setup кладём рядом, в систему он не ставится.
async function getInno() {
  const url = `https://github.com/jrsoftware/issrc/releases/download/is-${INNO.replaceAll('.', '_')}/innosetup-${INNO}.exe`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('GitHub ответил ' + res.status);
  const data = Buffer.from(await res.arrayBuffer());
  const sum = crypto.createHash('sha256').update(data).digest('hex');
  if (sum !== SHA256) throw new Error('Сумма не совпала: ' + sum);
  fs.mkdirSync(bin, { recursive: true });
  const exe = path.join(bin, 'innosetup.exe');
  fs.writeFileSync(exe, data);
  execFileSync(exe, ['/PORTABLE=1', '/CURRENTUSER', '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/DIR=' + inno]);
  fs.rmSync(exe);
}

(async () => {
  if (!fs.existsSync(path.join(bin, 'xray.exe'))) await require('./xray');
  if (!fs.existsSync(path.join(inno, 'ISCC.exe'))) await getInno();
  const out = path.resolve(process.argv[2] || '.');
  execFileSync(path.join(inno, 'ISCC.exe'), ['/Qp', `/DVersion=${version}`, `/DNode=${process.execPath}`, '/O' + out, path.join(__dirname, 'installer.iss')], { stdio: 'inherit' });
  const exe = path.join(out, 'WISP-VPN.exe');
  console.log(exe, Math.round(fs.statSync(exe).size / 2 ** 20) + ' МБ');
})();
