import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {parse} from 'acorn';
import {resolveLanguage} from '../web/i18n.js';
import en from '../web/locales/en.js';
test('界面语言遵循手动偏好和浏览器语言，未知语言使用英文',()=>{
 assert.equal(resolveLanguage('auto',['en-US','zh-CN']),'en');
 assert.equal(resolveLanguage('auto',['zh-Hant','en-US']),'zh-CN');
 assert.equal(resolveLanguage('zh-CN',['en-GB']),'zh-CN');
 assert.equal(resolveLanguage('en',['zh-CN']),'en');
 assert.equal(resolveLanguage('auto',['ja-JP']),'en');
});
test('静态界面和动态翻译都有英文目录，模板变量保持一致',async()=>{
 const html=await fs.readFile(new URL('../web/index.html',import.meta.url),'utf8');
 const js=await fs.readFile(new URL('../web/ui.js',import.meta.url),'utf8');
 const keys=new Set([...html.matchAll(/data-i18n(?:-(?:title|aria-label|placeholder|alt))?="([^"]+)"/g)].map(x=>x[1].replaceAll('&quot;','"').replaceAll('&amp;','&')));
 function visit(node){
  if(!node||typeof node!=='object')return;
  if(node.type==='CallExpression'&&node.callee?.name==='tr'&&typeof node.arguments[0]?.value==='string')keys.add(node.arguments[0].value);
  for(const value of Object.values(node))if(Array.isArray(value))value.forEach(visit);else if(value&&typeof value==='object')visit(value);
 }
 visit(parse(js,{ecmaVersion:'latest',sourceType:'module'}));
 assert.deepEqual([...keys].filter(k=>!Object.hasOwn(en,k)&&!Object.hasOwn(en,k.trim())),[]);
 for(const [key,value] of Object.entries(en))assert.deepEqual([...key.matchAll(/\{\d+\}/g)].map(x=>x[0]).sort(),[...value.matchAll(/\{\d+\}/g)].map(x=>x[0]).sort(),key);
});
