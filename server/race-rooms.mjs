import {randomInt} from 'node:crypto';
import {WebSocket, WebSocketServer} from 'ws';

// Ephemeral party rooms. The host's Godot simulation determines positions.
// Guests send only their own controls. No names, accounts or save data
// participate, and room results never award anything to persistent accounts.
const OPEN = WebSocket.OPEN;
const MAX_FRAME = 16 + 500 * 14;
const validTotal = value => Number.isInteger(value) && value >= 2 && value <= 500;

export function attachRaceRooms(server) {
  const ws = new WebSocketServer({noServer:true, maxPayload:MAX_FRAME, perMessageDeflate:false});
  const rooms = new Map();
  const send = (client, data) => {
    if (client.readyState === OPEN) client.send(JSON.stringify(data));
  };
  function announce(room) {
    const players = [...room.members.keys()];
    for (const [id, peer] of room.members) {
      send(peer, {type:'roster', id, code:room.code, total:room.total, started:room.started, players});
    }
  }
  function leave(client) {
    const room = client.room;
    if (!room) return;
    client.room = null;
    room.members.delete(client.seat);
    if (client.seat !== 0) {
      announce(room);
      return;
    }
    rooms.delete(room.code);
    for (const peer of room.members.values()) {
      peer.room = null;
      send(peer, {type:'closed', reason:'房主已离开，本场比赛结束'});
      peer.close(1000);
    }
    room.members.clear();
  }
  server.on('upgrade', (req, socket, head) => {
    let allowed = false;
    try {
      const origin = req.headers.origin && new URL(req.headers.origin);
      allowed = !origin || (['http:', 'https:'].includes(origin.protocol) && origin.host === req.headers.host);
    } catch {}
    if (!allowed || req.url !== '/race-room' || ws.clients.size >= 1000) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    ws.handleUpgrade(req, socket, head, client => ws.emit('connection', client));
  });
  ws.on('connection', client => {
    client.alive = true;
    client.on('pong', () => { client.alive = true; });
    client.on('close', () => leave(client));
    client.on('error', () => client.terminate());
    const error = reason => send(client, {type:'error', reason});
    let window = Date.now(), count = 0;
    client.on('message', (data, binary) => {
      const now = Date.now();
      if (now - window >= 1000) { window = now; count = 0; }
      if (++count > 80) { client.close(1008, 'rate'); return; }
      const room = client.room;
      if (binary) {
        if (!room?.started || client.seat !== 0 || data.length !== 16 + 14 * room.total ||
            data.readUInt16LE(0) !== room.total) return;
        for (const [id, peer] of room.members) {
          if (id !== 0 && peer.readyState === OPEN && peer.bufferedAmount < 4 * MAX_FRAME) peer.send(data);
        }
        return;
      }
      if (data.length > 300) return error('消息过长');
      let msg;
      try { msg = JSON.parse(data.toString()); } catch { return error('消息格式错误'); }
      if (!msg || typeof msg !== 'object') return error('消息格式错误');
      if (msg.type === 'leave') { leave(client); return; }
      if (!room) {
        if (msg.type === 'create') {
          if (!validTotal(msg.total) || rooms.size >= 128) return error('无法创建房间，请检查人数或稍后再试');
          let code;
          do { code = String(randomInt(100000, 1000000)); } while (rooms.has(code));
          const game = {code, total:msg.total, members:new Map([[0,client]]), started:false};
          rooms.set(code, game);
          client.seat = 0;
          client.room = game;
          announce(game);
          return;
        }
        if (msg.type === 'join') {
          const game = typeof msg.code === 'string' && rooms.get(msg.code);
          if (!game) return error('未找到房间，请核对 6 位房间码');
          if (game.started) return error('比赛已经开始，等下一场吧');
          if (game.members.size >= game.total) return error('房间已满');
          let seat = 1;
          while (game.members.has(seat)) seat++;
          game.members.set(seat, client);
          client.seat = seat;
          client.room = game;
          announce(game);
          return;
        }
        return error('请先加入房间');
      }
      if (msg.type === 'start' && client.seat === 0 && !room.started) {
        room.started = true;
        announce(room);
        return;
      }
      if (msg.type === 'again' && client.seat === 0 && room.started) {
        room.started = false;
        announce(room);
        return;
      }
      if (msg.type === 'input' && client.seat > 0) {
        // The last controls may cross the host's rematch packet in flight.
        if (!room.started) return;
        const {x, z, bits} = msg;
        if (![x,z].every(n => Number.isFinite(n) && Math.abs(n) <= 1) ||
            !Number.isInteger(bits) || bits < 0 || bits > 7) return;
        send(room.members.get(0), {type:'input', id:client.seat, x, z, bits});
        return;
      }
      error('当前不可执行这个操作');
    });
  });
  const timer = setInterval(() => {
    for (const client of ws.clients) {
      if (!client.alive) { client.terminate(); continue; }
      client.alive = false;
      client.ping();
    }
  }, 30000);
  timer.unref();
  server.on('close', () => {
    clearInterval(timer);
    for (const peer of ws.clients) peer.terminate();
    ws.close();
  });
  return {rooms, ws};
}
