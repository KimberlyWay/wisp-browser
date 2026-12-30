// Скачивает Xray в папку bin. Сумма из официального выпуска: другой файл сюда не попадёт.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const VERSION = 'v26.12.22';
const SHA256 = '911102b2e68f91e38c44a54081657c25c586a1f4119a809b68e24c2e382a369d';
const bin = path.join(__dirname, '..', 'bin');

module.exports = (async () => {
  const res = await fetch(`https://github.com/XTLS/Xray-core/releases/download/${VERSION}/Xray-windows-64.zip`);
  if (!res.ok) throw new Error('GitHub ответил ' + res.status);
  const data = Buffer.from(await res.arrayBuffer());
  const sum = crypto.createHash('sha256').update(data).digest('hex');
  if (sum !== SHA256) throw new Error('Сумма не совпала: ' + sum);

  fs.mkdirSync(bin, { recursive: true });
  const zip = path.join(bin, 'xray.zip');
  fs.writeFileSync(zip, data);
  execFileSync('C:/Windows/System32/tar.exe', ['-x', '-f', zip, '-C', bin, 'xray.exe', 'geoip.dat', 'geosite.dat', 'LICENSE']);
  fs.rmSync(zip);
  console.log(`Xray ${VERSION} готов: ${bin}`);
})();
