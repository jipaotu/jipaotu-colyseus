// 极跑兔·星能枪战 100人联机房 (Colyseus) — Railway Trial 免费小服
// 门槛: 王者(胜场>=300) 免费进; VIP(充值档位>=1) 优先进; 其余拒绝(打机器人升级)
// 优先级: 至尊黑钻5 > 黑金4 > 白金3 > 黄金2 > 星钻VIP1 > 王者0
// 诚实说明: wins/vipTier 目前由客户端上报, 上线收费前必须改服务端权威校验(防作弊)。
const http = require("http");
const express = require("express");
const { Server, Room } = require("colyseus");
const { WebSocketTransport } = require("@colyseus/ws-transport");
const { Schema, MapSchema, defineTypes } = require("@colyseus/schema");

const KING_WINS = 300;
const MAX_CLIENTS = 100;

class Player extends Schema {
  constructor() {
    super();
    this.account = ""; this.x = 0; this.y = 0; this.z = 0;
    this.hp = 100; this.wins = 0; this.vipTier = 0; this.badge = "";
  }
}
defineTypes(Player, {
  account: "string", x: "number", y: "number", z: "number",
  hp: "number", wins: "number", vipTier: "number", badge: "string",
});

class GunState extends Schema {
  constructor() { super(); this.players = new MapSchema(); this.roomCode = ""; this.map = ""; }
}
defineTypes(GunState, { players: { map: Player }, roomCode: "string", map: "string" });

function badgeFor(wins, vipTier) {
  const vip = ["", "💎星钻VIP", "💎黄金VIP", "💎白金VIP", "💎黑金VIP", "💎至尊黑钻"][vipTier] || "";
  const king = wins >= KING_WINS ? "👑王者" : "";
  return [king, vip].filter(Boolean).join(" ");
}

class Gun100Room extends Room {
  onCreate(options) {
    this.maxClients = MAX_CLIENTS;
    this.setState(new GunState());
    this.state.roomCode = String(options.roomCode || "");
    this.state.map = String(options.map || "city");
    this.setMetadata({ roomCode: this.state.roomCode, map: this.state.map });

    this.onMessage("move", (client, msg) => {
      const p = this.state.players.get(client.sessionId);
      if (!p || !msg) return;
      const clamp = (v) => Math.max(-500, Math.min(500, Number(v) || 0));
      p.x = clamp(msg.x); p.y = clamp(msg.y); p.z = clamp(msg.z);
    });

    this.onMessage("hit", (client, msg) => {
      const target = msg && this.state.players.get(String(msg.targetId || ""));
      if (!target || target.hp <= 0) return;
      const dmg = Math.max(1, Math.min(50, Number(msg.dmg) || 10));
      target.hp = Math.max(0, target.hp - dmg);
      this.broadcast("hit", { from: client.sessionId, targetId: msg.targetId, hp: target.hp });
    });
  }

  // 门槛校验: 王者或VIP才能进100人房
  onAuth(client, options) {
    const wins = Number(options.wins) || 0;
    const vipTier = Math.max(0, Math.min(5, Number(options.vipTier) || 0));
    if (wins < KING_WINS && vipTier < 1) {
      throw new Error("not_king_or_vip"); // 客户端收到后提示打机器人升级/充值VIP
    }
    return { wins, vipTier, priority: vipTier }; // VIP档位越高优先级越高, 王者=0
  }

  onJoin(client, options, auth) {
    const p = new Player();
    p.account = String(options.account || "guest").slice(0, 32);
    p.wins = auth.wins; p.vipTier = auth.vipTier;
    p.badge = badgeFor(auth.wins, auth.vipTier);
    this.state.players.set(client.sessionId, p);
    console.log(`join ${p.account} ${p.badge} room=${this.roomId} code=${this.state.roomCode} count=${this.clients.length}/${MAX_CLIENTS}`);
  }

  onLeave(client) {
    this.state.players.delete(client.sessionId);
  }
}

const app = express();
app.get("/health", (req, res) => res.json({ ok: true, service: "jipaotu-colyseus-100", maxClientsPerRoom: MAX_CLIENTS, kingWins: KING_WINS }));
app.get("/", (req, res) => res.json({ ok: true, rooms: ["gun100"], threshold: "king(300 wins) or VIP" }));

const server = http.createServer(app);
const gameServer = new Server({ transport: new WebSocketTransport({ server }) });
// 同房间码+同地图进同一房; 无码随机匹配同地图
gameServer.define("gun100", Gun100Room).filterBy(["roomCode", "map"]);

const port = Number(process.env.PORT) || 2567;
gameServer.listen(port).then(() => console.log(`colyseus listening on ${port}`));
