import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';

test('桌面控件不会把后台残留的活动对话框误认为前台应用',()=>{
  const probe=String.raw`
import ast,collections,pathlib,subprocess,types,sys
source=pathlib.Path('lib/desktop-controls.py').read_text()
if sys.argv[1]=='previous':source=source.replace('if exact or active and same_process:', 'if exact or active and (same_process or root.name):')
module=ast.parse(source)
code=ast.Module(body=[n for n in module.body if isinstance(n,ast.FunctionDef) and n.name in ('walk','control_name','tree')],type_ignores=[])
class State:
    def contains(self,flag):return flag in (1,2)
class Dialog:
    name='Unlock Login Keyring'
    childCount=0
    def getRoleName(self):return 'dialog'
    def getState(self):return State()
class App(list):
    name='gcr-prompter'
    def get_process_id(self):return 88
a11y=types.SimpleNamespace(STATE_SHOWING=1,STATE_ACTIVE=2,STATE_DEFUNCT=3,STATE_EDITABLE=4,Registry=types.SimpleNamespace(getDesktop=lambda _: [App([Dialog()])]))
subprocess.check_output=lambda *args,**kwargs:'777'
namespace=dict(deque=collections.deque,subprocess=subprocess,a11y=a11y,interface=lambda *args:None)
exec(compile(code,'desktop-controls.py','exec'),namespace)
root,app,rows=namespace['tree']('Example Domain - Chromium','111')
assert root is None and app is None and rows==[], 'A background keyring dialog was incorrectly returned as the Chromium foreground controls'
`;
  const old=spawnSync('/usr/bin/python3',['-c',probe,'previous'],{encoding:'utf8'});
  assert.equal(old.status,1,'previous selection must reproduce the foreground mismatch');
  assert.match(old.stderr,/background keyring dialog/);
  const current=spawnSync('/usr/bin/python3',['-c',probe,'current'],{encoding:'utf8'});
  assert.equal(current.status,0,current.stderr);
});
