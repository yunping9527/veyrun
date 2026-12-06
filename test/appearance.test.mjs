import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';

const source=await fs.readFile(new URL('../web/theme.js',import.meta.url),'utf8');
function browser({saved,dark=false,desktop,storageBlocked=false}={}){
  const listeners=new Map(),media={matches:dark,addEventListener(_type,handler){this.change=handler;}};
  const calls=[],storage=new Map(saved?[['veyrun.appearance',saved]]:[]);
  const root={dataset:{},style:{}},meta={setAttribute(_name,value){this.content=value;}};
  const context={URL,location:{href:'http://127.0.0.1:4328/'+(desktop?'?desktop=1':'')},
    document:{documentElement:root,querySelector(){return meta;}},
    localStorage:{getItem(key){if(storageBlocked)throw Error('unavailable');return storage.get(key)??null;},setItem(key,value){if(storageBlocked)throw Error('unavailable');storage.set(key,value);}},
    CustomEvent:class {constructor(type,options){this.type=type;this.detail=options.detail;}},
    matchMedia(){return media;},addEventListener(type,handler){listeners.set(type,handler);},
    dispatchEvent(event){listeners.get(event.type)?.(event);},
    veyrunDesktop:desktop?{appearance:desktop,setAppearance(value){calls.push(value);return Promise.resolve(true);}}:undefined
  };
  context.window=context;vm.runInNewContext(source,context);
  return {appearance:context.veyrunAppearance,root,meta,storage,calls,
    systemDark(value){media.matches=value;media.change();},
    storageEvent(value,key='veyrun.appearance'){listeners.get('storage')({key,newValue:value});}
  };
}

test('appearance applies before paint, persists an explicit choice and ignores later OS changes',()=>{
  const first=browser({saved:'dark'});
  assert.equal(first.root.dataset.theme,'dark');
  assert.equal(first.meta.content,'#181818');
  first.appearance.set('light');first.systemDark(true);
  assert.equal(first.root.dataset.theme,'light');
  const reopened=browser({saved:first.storage.get('veyrun.appearance'),dark:true});
  assert.equal(reopened.root.dataset.theme,'light');
});

test('system appearance follows OS changes without turning them into a saved manual preference',()=>{
  const page=browser({saved:'auto',dark:true});
  assert.equal(page.root.dataset.theme,'dark');page.systemDark(false);
  assert.equal(page.root.dataset.theme,'light');
  assert.equal(page.appearance.preference,'auto');
  assert.equal(page.storage.get('veyrun.appearance'),'auto');
});

test('desktop startup uses the native saved preference and sends manual changes through the narrow bridge',()=>{
  const page=browser({saved:'light',desktop:'dark'});
  assert.equal(page.root.dataset.theme,'dark');
  page.appearance.set('auto');page.systemDark(true);
  assert.equal(page.root.dataset.theme,'dark');
  assert.deepEqual(page.calls,['dark','auto']);
});

test('appearance still works with blocked storage, rejects unknown values and synchronizes across tabs',()=>{
  const page=browser({saved:'corrupt',storageBlocked:true});
  assert.equal(page.appearance.preference,'auto');
  page.appearance.set('dark');page.appearance.set('invalid');
  assert.equal(page.root.dataset.theme,'dark');
  page.storageEvent('light','unrelated');assert.equal(page.root.dataset.theme,'dark');
  page.storageEvent('light');assert.equal(page.root.dataset.theme,'light');
  page.storageEvent(null,null);assert.equal(page.appearance.preference,'auto');
});
