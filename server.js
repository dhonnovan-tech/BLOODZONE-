const http = require('http'), path = require('path'), express = require('express');
const { Server, Room } = require('colyseus');
const { WebSocketTransport } = require('@colyseus/ws-transport');
const MAX = 100, MIN = 35, WAIT = Number(process.env.WAIT || 30); // segundos procurando gente

class Partida extends Room {
  onCreate({ mode }) {
    this.x1 = mode === 'x1';
    this.maxClients = this.x1 ? 2 : MAX; this.sz = this.x1 || String(mode).startsWith('solo') ? 1 : 3;
    this.started = false; this.slots = new Map(); this.left = WAIT;
    this.clock.setInterval(() => {
      if (this.started || !this.clients.length) return;
      if (this.x1) return this.clients.length === 2 ? this.begin() : this.broadcast('wait', { n: 1, left: 0 });
      if (--this.left <= 0 || this.clients.length >= MAX) this.begin();
      else this.broadcast('wait', { n: this.clients.length, left: this.left });
    }, 1000);
    const slot = c => this.slots.get(c.sessionId);
    const dono = (c, s) => s === slot(c) || (c === this.host && !this.humanos.has(s)); // bots são do anfitrião
    for (const type of ['pos', 'shot', 'dead']) this.onMessage(type, (c, m) =>
      this.started && dono(c, m?.s) && this.broadcast(type, m, { except: c }));
    this.onMessage('bots', (c, m) => this.started && c === this.host && this.broadcast('bots', m, { except: c }));
    this.onMessage('hit', (c, m) => {
      if (!this.started || !dono(c, m?.s)) return;
      const alvo = this.clients.find(o => slot(o) === m.to) || (!this.humanos.has(m.to) && this.host);
      if (alvo) alvo.send('hit', { to: m.to, s: m.s, head: !!m.head, amt: Math.min(100, +m.amt || 0) });
    });
  }
  onJoin(c, o) { c.userData = o?.look; }
  begin() {
    this.started = true; this.lock(); this.host = this.clients[0];
    const seed = Math.floor(Math.random() * 1e9), looks = {};
    this.clients.forEach((c, i) => { this.slots.set(c.sessionId, i); looks[i] = c.userData || {}; });
    this.humanos = new Set(this.slots.values());
    const total = Math.ceil(Math.max(this.x1 ? 2 : MIN, this.clients.length) / this.sz) * this.sz; // times completos
    this.clients.forEach((c, i) => c.send('go', { seed, slot: i, total, sz: this.sz, looks, host: c === this.host }));
  }
  onLeave(c) {
    if (!this.started) return;
    this.broadcast('dead', { s: this.slots.get(c.sessionId) });
    if (c === this.host) { this.host = this.clients.find(o => o !== c); this.host?.send('host'); }
  }
}

const app = express();
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));
for (const f of ['manifest.json', 'sw.js', 'icon-192.png', 'icon-512.png'])
  app.get('/' + f, (req, res) => res.sendFile(path.join(__dirname, f)));
const server = http.createServer(app);
const game = new Server({ transport: new WebSocketTransport({ server }) });
game.define('partida', Partida).filterBy(['mode']);
game.listen(Number(process.env.PORT) || 2567).then(() => console.log('servidor ligado'));
