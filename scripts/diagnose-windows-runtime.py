"""Fail with the native loader's actual error instead of waiting behind a dialog."""
import ctypes,pathlib,subprocess,time
exe=pathlib.Path('dist/runtime/bin/qemu-system-x86_64.exe').resolve()
process=subprocess.Popen([str(exe),'--version'],stdout=subprocess.PIPE,stderr=subprocess.PIPE)
user=ctypes.windll.user32
user.GetWindowTextLengthW.argtypes=[ctypes.c_void_p]
user.GetWindowTextW.argtypes=[ctypes.c_void_p,ctypes.c_wchar_p,ctypes.c_int]
user.GetWindowThreadProcessId.argtypes=[ctypes.c_void_p,ctypes.POINTER(ctypes.c_ulong)]
callback=ctypes.WINFUNCTYPE(ctypes.c_bool,ctypes.c_void_p,ctypes.c_void_p)
messages=[]
def window_text(handle):
    count=user.GetWindowTextLengthW(handle)
    text=ctypes.create_unicode_buffer(count+1)
    user.GetWindowTextW(handle,text,count+1)
    return text.value
@callback
def child(handle,_):
    text=window_text(handle)
    if text:messages.append(text)
    return True
@callback
def window(handle,_):
    pid=ctypes.c_ulong()
    user.GetWindowThreadProcessId(handle,ctypes.byref(pid))
    if pid.value==process.pid:
        messages.append(window_text(handle));user.EnumChildWindows(handle,child,0)
    return True
for _ in range(50):
    if process.poll() is not None:break
    user.EnumWindows(window,0)
    if messages:
        process.kill();print('Native QEMU window:',messages,flush=True);raise RuntimeError('Native QEMU could not load')
    time.sleep(.2)
if process.poll() is None:
    subprocess.run(['powershell.exe','-NoProfile','-Command',"Get-WinEvent -FilterHashtable @{LogName='Application';StartTime=(Get-Date).AddMinutes(-5)} -MaxEvents 6 -ErrorAction SilentlyContinue | Format-List Id,ProviderName,Message"],timeout=15000)
    process.kill();raise RuntimeError('Native QEMU --version did not finish')
stdout,stderr=process.communicate()
print('QEMU exit',process.returncode,stdout.decode(errors='replace'),stderr.decode(errors='replace'),flush=True)
if process.returncode:raise RuntimeError('QEMU version probe failed')
