#!/usr/bin/env node
// Build-time conversion only. The Godot game reads resources without JS code.
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {makeLevel,WORLDS,TOTAL_LEVELS} from '../dist/levels.js';
import {CHALLENGES,makeChallenge,CHALLENGE_CHUNK_METERS} from '../dist/challenges.js';
import {Game,PHYSICS,COLLAPSE_TIMING,WEAPONS} from '../dist/engine.js';
import {GADGETS,COMPLETION_REWARD_ITEMS} from '../dist/gadgets.js';
import {AVATARS} from '../dist/avatars.js';
import {ENEMY_TYPES} from '../dist/enemies.js';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const output=path.join(root,'godot/data');
const quick=process.argv.includes('--quick');
const packOnly=process.argv.includes('--pack-only');
const samples=[1,2,4,6,7,9,12,17,101,501,989,990,992,997,999,1000];
const ids=quick?samples:Array.from({length:TOTAL_LEVELS},(_,i)=>i+1);
// Cell indices and the raster grid exist only for the former renderer. Physics
// surfaces and exact progress geometry remain intact in the new resources.
const omit=new Set(['grid','path','size','cx','cz']);
const compact=value=>JSON.parse(JSON.stringify(value,(key,item)=>omit.has(key)?undefined:item));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const pad=n=>String(n).padStart(4,'0');
let manifest={schemaVersion:1,complete:!quick,mapCount:ids.length,challengeCount:ids.length,files:[]};
for(const dir of ['maps','challenges'])await mkdir(path.join(output,dir),{recursive:true});
// One ZIP is easier to clone or upload than 2000 separate resources. The stored
// entries are already gzipped; ZIP compression would only waste build time.
const crcTable=Array.from({length:256},(_,index)=>{
 let crc=index;for(let bit=0;bit<8;bit++)crc=(crc&1)?(0xedb88320^(crc>>>1)):(crc>>>1);return crc>>>0;
});
function crc32(bytes){let crc=0xffffffff;for(const byte of bytes)crc=crcTable[(crc^byte)&255]^(crc>>>8);return (crc^0xffffffff)>>>0;}
async function packArchive(){
 const locals=[],directory=[];let offset=0;
 for(const entry of manifest.files){
  const name=Buffer.from(entry.path),data=await readFile(path.join(output,entry.path));
  if(sha(data)!==entry.sha256)throw new Error(`Resource changed during archive build: ${entry.path}`);
  const crc=crc32(data),local=Buffer.alloc(30),central=Buffer.alloc(46);
  local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(20,4);local.writeUInt16LE(0x800,6);local.writeUInt16LE(0,8);
  local.writeUInt16LE(23585,12);local.writeUInt32LE(crc,14);local.writeUInt32LE(data.length,18);local.writeUInt32LE(data.length,22);local.writeUInt16LE(name.length,26);
  central.writeUInt32LE(0x02014b50,0);central.writeUInt16LE(20,4);central.writeUInt16LE(20,6);central.writeUInt16LE(0x800,8);central.writeUInt16LE(0,10);
  central.writeUInt16LE(23585,14);central.writeUInt32LE(crc,16);central.writeUInt32LE(data.length,20);central.writeUInt32LE(data.length,24);central.writeUInt16LE(name.length,28);central.writeUInt32LE(offset,42);
  locals.push(local,name,data);directory.push(central,name);offset+=local.length+name.length+data.length;
 }
 const central=Buffer.concat(directory),end=Buffer.alloc(22);
 end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(manifest.files.length,8);end.writeUInt16LE(manifest.files.length,10);end.writeUInt32LE(central.length,12);end.writeUInt32LE(offset,16);
 const archive=Buffer.concat([...locals,central,end]);
 await writeFile(path.join(output,'scenes.zip'),archive);
 manifest.sceneArchive={path:'scenes.zip',entries:manifest.files.length,bytes:archive.length,sha256:sha(archive),format:'zip-stored-gzip-json'};
}
if(packOnly){
 manifest=JSON.parse(await readFile(path.join(output,'manifest.json'),'utf8'));
 await packArchive();
 await writeFile(path.join(output,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
 process.stdout.write(JSON.stringify(manifest.sceneArchive)+'\n');
 process.exit(0);
}
const catalog={schemaVersion:1,engine:'Godot',challenges:CHALLENGES,avatars:AVATARS,enemyTypes:ENEMY_TYPES,gadgets:GADGETS,rewardItems:COMPLETION_REWARD_ITEMS,physics:PHYSICS,weapons:WEAPONS,worlds:WORLDS,collapseTiming:COLLAPSE_TIMING,challengeChunkMeters:CHALLENGE_CHUNK_METERS,beanRefreshSeconds:30,shieldRefreshSeconds:100,resetCooldownSeconds:10,attackRepeatSeconds:.3,advertSeconds:6};
await writeFile(path.join(output,'catalog.json'),JSON.stringify(catalog));
async function store(group,number,game){
 const level=compact({...game.level,checkpoints:game.level.platforms.filter(p=>p.checkpoint).map(p=>p.id),gadgetPickups:game.gadgetPickups,shieldPickups:game.shieldPickups});
 const json=Buffer.from(JSON.stringify(level));
 const compressed=gzipSync(json,{level:9});
 const name=`${group}/${pad(number)}.json.gz`;
 await writeFile(path.join(output,name),compressed);
 manifest.files.push({path:name,bytes:compressed.length,jsonBytes:json.length,sha256:sha(compressed)});
}
const base=makeLevel(1);
for(const number of ids){
 await store('maps',number,new Game(number===1?base:makeLevel(number)));
 await store('challenges',number,new Game(makeChallenge(base,CHALLENGES[number-1].id)));
 if(quick||number%100===0)process.stdout.write(`Godot resources: ${number}/1000${quick?' (quick)':''}\n`);
}
manifest.totalBytes=manifest.files.reduce((sum,file)=>sum+file.bytes,0);
manifest.catalogSha256=sha(await readFile(path.join(output,'catalog.json')));
await packArchive();
await writeFile(path.join(output,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
process.stdout.write(JSON.stringify({complete:manifest.complete,maps:ids.length,challenges:ids.length,compressedBytes:manifest.totalBytes,archive:manifest.sceneArchive})+'\n');
