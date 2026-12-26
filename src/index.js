// 极跑兔·星能枪战 配对服务器 v250 (Colyseus) — Railway Trial 免费小服
// v235 配对加门槛: 团队竞技8人/点对点2人/100人房 全部王者(玩300)/VIP才能进, 服务端验token, 没到拒绝(not_king_or_vip)打人机升级;
// 房号只认号+模式(地图不同也同房, 房主地图为准)。服务端分队+房主开始广播go+开局锁房。
// 门槛: 王者(玩>=300次) 免费进; VIP(充值档位>=1) 优先进; 其余拒绝(打机器人升级)
// 优先级: 至尊黑钻5 > 黑金4 > 白金3 > 黄金2 > 星钻VIP1 > 王者0
// v233: wins/VIP 不再信客户端上报, 用登录 token 向 jipaotu.com/game-api/gun-rank 服务端核验。
const http = require("http");
const express = require("express");
const { Server, Room } = require("colyseus");
const { WebSocketTransport } = require("@colyseus/ws-transport");
const { Schema, MapSchema, defineTypes } = require("@colyseus/schema");

const KING_PLAYS = 300; // v236 king = 300 matches played (win or lose)
const MAX_CLIENTS = 100;

class Player extends Schema {
  constructor() {
    super();
    this.account = ""; this.x = 0; this.y = 0; this.z = 0;
    this.hp = 100; this.deadAt = 0; this.plays = 0; this.wins = 0; this.vipTier = 0; this.badge = ""; this.team = 0; this.host = false;
  }
}
defineTypes(Player, {
  account: "string", x: "number", y: "number", z: "number",
  hp: "number", plays: "number", wins: "number", vipTier: "number", badge: "string", team: "number", host: "boolean",
});

class GunState extends Schema {
  constructor() { super(); this.players = new MapSchema(); this.roomCode = ""; this.map = ""; this.mode = "team"; this.started = false; }
}
defineTypes(GunState, { players: { map: Player }, roomCode: "string", map: "string", mode: "string", started: "boolean" });

function badgeFor(plays, vipTier) {
  const vip = ["", "💎星钻VIP", "💎黄金VIP", "💎白金VIP", "💎黑金VIP", "💎至尊黑钻"][vipTier] || "";
  const king = plays >= KING_PLAYS ? "👑王者" : "";
  return [king, vip].filter(Boolean).join(" ");
}

class Gun100Room extends Room {
  onCreate(options) {
    const mode = ["team", "duel", "100"].includes(options.mode) ? options.mode : "team";
    this.maxClients = mode === "duel" ? 2 : mode === "team" ? 8 : MAX_CLIENTS;
    this.setState(new GunState());
    this.state.roomCode = String(options.roomCode || "");
    this.state.map = String(options.map || "0");
    this.state.mode = mode;
    this.setMetadata({ roomCode: this.state.roomCode, map: this.state.map, mode });

    this.onMessage("move", (client, msg) => {
      const p = this.state.players.get(client.sessionId);
      if (!p || !msg) return; if(msg.al===0&&p.hp>0){p.hp=0;p.deadAt=Date.now();}else if(msg.al&&p.hp<=0&&Date.now()-(p.deadAt||0)>1800){p.hp=100;p.deadAt=0;}
      const clamp = (v) => Math.max(-500, Math.min(500, Number(v) || 0));
      // anti-teleport: at most 6 units per move message
      const step = (cur, v) => cur + Math.max(-6, Math.min(6, clamp(v) - cur));
      p.x = step(p.x, msg.x); p.y = step(p.y, msg.y); p.z = step(p.z, msg.z);
    });

    this.onMessage("start", (client) => {
      const me = this.state.players.get(client.sessionId);
      if (!me || !me.host || this.state.started) return;
      this.state.started = true;
      this.lock(); // 开局锁房, 随机配对的人进新房
      this.broadcast("go", { map: this.state.map, mode: this.state.mode });
    });

    const lastHit = new Map();
    this.onMessage("hit", (client, msg) => {
      const target = msg && this.state.players.get(String(msg.targetId || ""));
      const me = this.state.players.get(client.sessionId);
      if(me&&me.hp<=0&&Date.now()-(me.deadAt||0)>1800){me.hp=100;me.deadAt=0;} if(target&&target.hp<=0&&Date.now()-(target.deadAt||0)>1800){target.hp=100;target.deadAt=0;} if (!target || !me || target === me || target.hp <= 0 || me.hp <= 0) return;
      if (target.team && me.team && target.team === me.team) return; // 不打队友
      const now = Date.now();
      if (now - (lastHit.get(client.sessionId) || 0) < 50) return; // fire-rate cap
      const dist = Math.hypot(target.x - me.x, target.y - me.y);
      if (dist > 34) return; // out of range
      lastHit.set(client.sessionId, now);
      const dmg = Math.max(1, Math.min(90, Number(msg.dmg) || 10));
      target.hp = Math.max(0, target.hp - dmg); if(target.hp<=0)target.deadAt=Date.now();
      this.broadcast("hit", { from: client.sessionId, targetId: msg.targetId, hp: target.hp, dmg });
    });
  }

  // 门槛校验: 王者或VIP才能进真人配对/100人房 (v235 全模式门槛, 服务端核验, 不信客户端上报)
  async onAuth(client, options) {
    const token = String(options.token || "");
    if (!token) throw new Error("not_king_or_vip");
    let j = null;
    try {
      const r = await fetch(process.env.RANK_VERIFY_URL || "https://jipaotu.com/game-api/gun-rank", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ token }),
        signal: AbortSignal.timeout(8000),
      });
      j = await r.json().catch(() => null);
    } catch (e) { throw new Error("verify_unavailable"); }
    if (!j || !j.ok) throw new Error("not_king_or_vip");
    const plays = Number(j.plays != null ? j.plays : j.wins) || 0; // legacy wins fallback
    const vipTier = Math.max(0, Math.min(5, Number(j.vip) || 0));
    const mode = ["team", "duel", "100"].includes(options.mode) ? options.mode : "team";
    if (plays < KING_PLAYS && vipTier < 1) throw new Error("not_king_or_vip"); // v235 team/duel/100 全加门槛
    return { plays, wins: plays, vipTier, priority: vipTier, account: String(j.username || options.account || "guest") };
  }

  onJoin(client, options, auth) {
    const p = new Player();
    p.account = String(auth.account || options.account || "guest").slice(0, 32);
    p.plays = auth.plays; p.wins = auth.plays; p.vipTier = auth.vipTier;
    p.badge = badgeFor(auth.plays, auth.vipTier);
    let t1 = 0, t2 = 0;
    this.state.players.forEach((pl) => { if (pl.team === 1) t1++; else if (pl.team === 2) t2++; });
    p.team = t1 <= t2 ? 1 : 2; p.x=p.team===1?2.5:23.5;p.y=9;p.z=p.team===1?0:Math.PI;p.deadAt=0; // 服务端分队, 两队均衡
    p.host = this.state.players.size === 0;
    this.state.players.set(client.sessionId, p);
    console.log(`join ${p.account} ${p.badge} room=${this.roomId} code=${this.state.roomCode} count=${this.clients.length}/${MAX_CLIENTS}`);
  }

  onLeave(client) {
    const wasHost = this.state.players.get(client.sessionId)?.host;
    this.state.players.delete(client.sessionId);
    if (wasHost && !this.state.started) {
      const next = this.state.players.values().next().value;
      if (next) next.host = true;
    }
  }
}

const app = express();
app.get("/health", (req, res) => res.json({ ok: true, service: "jipaotu-colyseus-match", version: "v250", modes: { team: 8, duel: 2, "100": MAX_CLIENTS }, kingPlays: KING_PLAYS, kingWins: KING_PLAYS }));
app.get("/", (req, res) => res.json({ ok: true, rooms: ["gun100"], threshold: "king(300 matches played) or VIP for team/duel/100" }));

const server = http.createServer(app);
const gameServer = new Server({ transport: new WebSocketTransport({ server }) });
// v234: 同房间码+同模式进同一房(地图不同也同房); 随机配对用 RAND-地图-模式 做房号池
gameServer.define("gun100", Gun100Room).filterBy(["roomCode", "mode"]);

const port = Number(process.env.PORT) || 2567;
gameServer.listen(port).then(() => console.log(`colyseus listening on ${port}`));
