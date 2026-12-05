import test from 'node:test';
import assert from 'node:assert/strict';
import {machineOptions} from '../lib/host-platform.mjs';
import {runtimeEnvironment} from '../lib/desktop-setup.mjs';
test('Windows uses native x86 acceleration with explicit software fallback and Windows PATH separators',()=>{
 assert.ok(machineOptions('win32').includes('whpx,kernel-irqchip=off'));
 assert.ok(machineOptions('win32',{software:true}).includes('tcg,thread=multi'));
 assert.ok(machineOptions('darwin').includes('virt,accel=hvf'));
 const env=runtimeEnvironment('resources',{PATH:'old-path',DYLD_LIBRARY_PATH:'unsafe'},'win32');
 assert.ok(env.PATH.includes(';old-path'));assert.equal(env.OPENSSL_CONF,'NUL');assert.equal(env.DYLD_LIBRARY_PATH,undefined);
});
