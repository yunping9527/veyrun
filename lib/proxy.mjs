import http from 'node:http';
import net from 'node:net';
import {lookup} from 'node:dns/promises';

function isPublic(ip) {
  const [a,b,c] = ip.split('.').map(Number);
  return a > 0 && a < 224 && a !== 10 && a !== 127 &&
    !(a === 100 && b >= 64 && b < 128) && !(a === 169 && b === 254) &&
    !(a === 172 && b >= 16 && b < 32) && !(a === 192 && [0,168].includes(b)) &&
    !(a === 192 && b === 88 && c === 99) && !(a === 198 && [18,19].includes(b)) &&
    !(a === 198 && b === 51 && c === 100) && !(a === 203 && b === 0 && c === 113);
}
async function target(host) {
  const {address} = await lookup(host, {family:4});
  if (!isPublic(address)) throw Error('仅允许公网 HTTP/HTTPS');
  return address;
}
export function makeProxy(allowed) {
  const connections = new Set();
  const proxy = http.createServer(async (req, res) => {
    try {
      const u = new URL(req.url);
      if (u.protocol !== 'http:' || (u.port && u.port !== '80') || u.username || u.password) throw Error('无效的 HTTP 地址');
      if (!allowed(u.hostname,'http')) throw Error('虚拟机联网已关闭');
      const ip = await target(u.hostname);
      if (!allowed(u.hostname,'http')) throw Error('虚拟机联网已关闭');
      const headers = {...req.headers, host:u.host, connection:'close'};
      for (const key of ['proxy-authorization','proxy-connection','upgrade']) delete headers[key];
      const out = http.request({host:ip, port:80, path:u.pathname+u.search, method:req.method, headers, timeout:35_000, agent:false}, r => {
        res.writeHead(r.statusCode ?? 502, r.headers);
        r.pipe(res);
      });
      out.on('timeout', () => out.destroy());
      out.on('error', () => {if (!res.headersSent) res.writeHead(502).end(); else res.destroy();});
      res.on('close', () => out.destroy());
      req.pipe(out);
    } catch { res.writeHead(403).end('Network unavailable'); }
  });
  proxy.on('connection', socket => {
    connections.add(socket);
    socket.setTimeout(90_000, () => socket.destroy());
    socket.on('close', () => connections.delete(socket));
  });
  proxy.on('connect', async (req, client, head) => {
    client.on('error', () => {});
    try {
      const match = /^([a-z0-9.-]+):443$/i.exec(req.url);
      if (!match || !allowed(match[1],'connect')) throw Error();
      const ip = await target(match[1]);
      if (!allowed(match[1],'connect') || client.destroyed) throw Error();
      const peer = net.connect({host:ip,port:443,timeout:90_000});
      peer.on('error', () => client.destroy());
      peer.on('timeout', () => peer.destroy());
      peer.on('close', () => client.destroy());
      client.on('close', () => peer.destroy());
      peer.once('connect', () => {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head.length) peer.write(head);
        client.pipe(peer).pipe(client);
      });
    } catch {client.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n');}
  });
  proxy.on('upgrade', (_, socket) => socket.destroy());
  return {proxy, disconnect:() => {for (const socket of connections) socket.destroy();}};
}
