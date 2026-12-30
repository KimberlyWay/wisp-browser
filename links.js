// Подписки, которые отдают не готовые конфиги Xray, а список ссылок
// vless:// trojan:// ss:// vmess:// — превращаем каждую ссылку в конфиг.

const unb64 = (s) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
const note = (s) => { try { return s ? unb64(s) : ''; } catch { return ''; } };
const list = (s) => (s ? s.split(',').filter(Boolean) : undefined);

function stream(q, host) {
  const network = { raw: 'tcp', splithttp: 'xhttp', h2: 'xhttp' }[q.type] || q.type || 'tcp';
  const s = { network, security: q.security || 'none' };
  if (s.security === 'reality') {
    s.realitySettings = {
      serverName: q.sni, fingerprint: q.fp || 'chrome', publicKey: q.pbk,
      shortId: q.sid || '', spiderX: q.spx || '/', mldsa65Verify: q.pqv,
    };
  }
  if (s.security === 'tls') {
    s.tlsSettings = { serverName: q.sni || q.host || host, fingerprint: q.fp || 'chrome', alpn: list(q.alpn) };
  }
  if (network === 'ws') s.wsSettings = { path: q.path || '/', host: q.host };
  if (network === 'httpupgrade') s.httpupgradeSettings = { path: q.path || '/', host: q.host };
  if (network === 'grpc') s.grpcSettings = { serviceName: q.serviceName || '', authority: q.authority, multiMode: q.mode === 'multi' };
  if (network === 'xhttp') {
    s.xhttpSettings = { path: q.path || '/', host: q.host, mode: q.mode || 'auto' };
    if (q.extra) s.xhttpSettings.extra = JSON.parse(q.extra);
  }
  return s;
}

function parse(link) {
  if (link.startsWith('vmess://')) {
    const v = JSON.parse(unb64(link.slice(8)));
    return [v.ps, note(v.serverDescription), {
      protocol: 'vmess',
      settings: { address: v.add, port: Number(v.port), id: v.id, security: v.scy || 'auto' },
      streamSettings: stream({ type: v.net, security: v.tls, sni: v.sni, host: v.host, path: v.path, serviceName: v.path, fp: v.fp, alpn: v.alpn }, v.add),
    }];
  }
  const u = new URL(link.trim());
  const q = Object.fromEntries(u.searchParams);
  const [title, description] = u.hash.slice(1).split('?serverDescription=');
  const name = decodeURIComponent(title);
  const caption = note(description && decodeURIComponent(description));
  const address = u.hostname.replace(/^\[|\]$/g, '');
  const port = Number(u.port) || 443;
  const user = decodeURIComponent(u.username);
  if (u.protocol === 'vless:') {
    return [name, caption, {
      protocol: 'vless',
      settings: { address, port, id: user, flow: q.flow || '', encryption: q.encryption || 'none' },
      streamSettings: stream(q, address),
    }];
  }
  if (u.protocol === 'trojan:') {
    return [name, caption, {
      protocol: 'trojan',
      settings: { address, port, password: user },
      streamSettings: stream({ ...q, security: q.security || 'tls' }, address),
    }];
  }
  if (u.protocol === 'ss:') {
    const pair = u.password ? `${user}:${decodeURIComponent(u.password)}` : unb64(user);
    const cut = pair.indexOf(':');
    return [name, caption, { protocol: 'shadowsocks', settings: { address, port, method: pair.slice(0, cut), password: pair.slice(cut + 1) } }];
  }
  throw new Error('Неизвестный вид ссылки');
}

// Текст подписки → список конфигов. Непонятные строки пропускаем.
module.exports = function fromLinks(text) {
  let body = text.trim();
  if (!body.includes('://')) body = unb64(body);
  const out = [];
  for (const line of body.split(/\s*\n\s*/)) {
    try {
      const [name, serverDescription, outbound] = parse(line);
      out.push({
        remarks: name,
        meta: { serverDescription },
        outbounds: [{ tag: 'proxy', ...outbound }, { tag: 'direct', protocol: 'freedom' }],
        routing: { rules: [{ type: 'field', ip: ['geoip:private'], outboundTag: 'direct' }] },
      });
    } catch {}
  }
  return out;
};
