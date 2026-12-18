import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {WebSocket} from 'ws';
import {attachRaceRooms} from '../server/race-rooms.mjs';

async function setup(t) {
  const server=createServer();
  const {rooms,ws}=attachRaceRooms(server);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url='ws://127.0.0.1:'+server.address().port+'/race-room';
  const clients=[];
  t.after(async()=>{
    for (const c of clients) c.terminate();
    for (const c of ws.clients) c.terminate();
    await new Promise(resolve=>server.close(resolve));
  });
  async function connect() {
    const c = new WebSocket(url);
    clients.push(c);
    await once(c,'open');
    c.sendJSON = data => c.send(JSON.stringify(data));
    c.next = async msg => {
      const pending=once(c,'message',{signal:AbortSignal.timeout(3000)});
      if(msg)c.sendJSON(msg);
      const [data,isBinary]=await pending;
      return isBinary ? data : JSON.parse(data.toString());
    };
    return c;
  }
  return {connect,url,rooms};
}

test('Two-seat rooms protect host commands and accept only the guest’s own controls', async t=>{
  const {connect,rooms}=await setup(t);
  const host=await connect(), guest=await connect(), late=await connect();
  assert.equal((await host.next({type:'create',total:501})).type,'error');
  const created=await host.next({type:'create',total:2});
  assert.match(created.code,/^\d{6}$/);
  assert.deepEqual(created.players,[0]);
  const update=host.next();
  assert.equal((await guest.next({type:'join',code:created.code})).id,1);
  assert.deepEqual((await update).players,[0,1]);
  assert.equal((await late.next({type:'join',code:created.code})).type,'error');
  assert.equal((await guest.next({type:'start'})).type,'error');
  const started=guest.next();
  assert.equal((await host.next({type:'start'})).started,true);
  assert.equal((await started).started,true);
  const input=host.next();
  guest.sendJSON({type:'input',id:0,x:4,z:2,bits:99});
  guest.sendJSON({type:'input',id:0,x:0,z:1,bits:4});
  assert.deepEqual(await input,{type:'input',id:1,x:0,z:1,bits:4});
  const frame=Buffer.alloc(44);
  frame.writeUInt16LE(2,0);
  const snapshot=guest.next();
  host.send(Buffer.alloc(14));
  host.send(frame);
  assert.deepEqual(await snapshot,frame);
  const refreshed=guest.next();
  await host.next({type:'again'});
  assert.equal((await refreshed).started,false);
  const leaves=host.next();
  guest.close();
  assert.deepEqual((await leaves).players,[0]);
  const closed=once(rooms.get(created.code).members.get(0),'close');
  host.close();
  await closed;
  assert.equal(rooms.size,0);
});

test('500-seat room locks on start, replaces departures, ends when the host leaves', async t=>{
  const {connect}=await setup(t);
  const host=await connect(), guest=await connect(), late=await connect();
  const {code}=await host.next({type:'create',total:500});
  const ready=host.next();
  await guest.next({type:'join',code});
  assert.equal((await ready).total,500);
  const active=guest.next();
  await host.next({type:'start'});
  await active;
  assert.match((await late.next({type:'join',code})).reason,/已经开始/);
  const large=Buffer.alloc(7016);
  large.writeUInt16LE(500);
  const data=guest.next();
  host.send(large);
  assert.deepEqual(await data,large);
  const done=guest.next();
  host.close();
  assert.equal((await done).type,'closed');
});

test('No connections from an unrelated web origin',async t=>{
  const {url}=await setup(t);
  const bad=new WebSocket(url,{origin:'https://example.invalid'});
  const [err]=await once(bad,'error');
  assert.match(err.message,/403/);
});
