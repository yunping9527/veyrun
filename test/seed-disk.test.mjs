import test from 'node:test';
import assert from 'node:assert/strict';
import {seedDisk} from '../lib/seed-disk.mjs';
test('FAT16 seed preserves long filenames and UTF-8 data without host dependencies',()=>{
 const contents=JSON.stringify({publicKey:'ssh-ed25519 AAAA test',note:'中文'}),disk=seedDisk({'instance.json':contents});
 assert.equal(disk.length,8*1024**2);assert.equal(disk.readUInt16LE(510),0xaa55);assert.equal(disk.toString('ascii',43,54),'VEYRUN_SEED');
 const fatSectors=disk.readUInt16LE(22),root=(1+2*fatSectors)*512;
 const first=disk.subarray(root+32,root+64),second=disk.subarray(root+64,root+96);
 assert.equal(first[0],0x42);assert.equal(second[0],1);assert.equal(first[11],15);
 const offsets=[1,3,5,7,9,14,16,18,20,22,24,28,30];
 const name=Buffer.concat([second,first].flatMap(entry=>offsets.map(at=>entry.subarray(at,at+2)))).toString('utf16le').split('\0')[0];
 assert.equal(name,'instance.json');
 const record=disk.subarray(root+96,root+128),cluster=record.readUInt16LE(26),start=(1+fatSectors*2+32+cluster-2)*512;
 assert.equal(disk.subarray(start,start+record.readUInt32LE(28)).toString(),contents);
 assert.deepEqual(disk.subarray(512,512+fatSectors*512),disk.subarray(512+fatSectors*512,512+fatSectors*1024));
 assert.throws(()=>seedDisk({'../key':'x'}),/Invalid/);
});
