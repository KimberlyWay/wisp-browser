// Складывает папку в zip. Системный tar на английской Windows падает на русских именах файлов.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const list = (dir) => fs.readdirSync(dir, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? list(path.join(dir, e.name)) : path.join(dir, e.name)));

module.exports = function zip(dir, out) {
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const body = [], index = [];
  let offset = 0;
  for (const file of list(dir)) {
    const name = Buffer.from(path.relative(path.dirname(dir), file).replaceAll('\\', '/'));
    const data = fs.readFileSync(file);
    const packed = zlib.deflateRawSync(data, { level: 9 });
    const info = Buffer.alloc(26); // общая часть обоих заголовков
    info.writeUInt16LE(20, 0);
    info.writeUInt16LE(0x800, 2); // имена в UTF-8
    info.writeUInt16LE(8, 4);
    info.writeUInt16LE(time, 6);
    info.writeUInt16LE(date, 8);
    info.writeUInt32LE(zlib.crc32(data), 10);
    info.writeUInt32LE(packed.length, 14);
    info.writeUInt32LE(data.length, 18);
    info.writeUInt16LE(name.length, 22);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    body.push(Buffer.from('PK\x03\x04'), info, name, packed);
    index.push(Buffer.from('PK\x01\x02'), Buffer.from([20, 0]), info, tail, name);
    offset += 30 + name.length + packed.length;
  }
  const count = index.length / 5;
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(count, 8);
  end.writeUInt16LE(count, 10);
  end.writeUInt32LE(Buffer.concat(index).length, 12);
  end.writeUInt32LE(offset, 16);
  fs.writeFileSync(out, Buffer.concat([...body, ...index, end]));
};
