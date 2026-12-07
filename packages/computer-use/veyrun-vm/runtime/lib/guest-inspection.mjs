import {quote,proxyURL} from './vm.mjs';

// Fixed readers remain available while a dispatched command has an unknown
// outcome. No model-provided shell, executable or systemctl verb is accepted.
const helper=String.raw`
import json, os, stat, subprocess, sys
op, value, proxy = sys.argv[1:]
def command(args, seconds=4):
    try:
        r = subprocess.run(args, stdin=subprocess.DEVNULL, capture_output=True, timeout=seconds)
        return {'exit': r.returncode, 'output': (r.stdout + r.stderr)[:8000].decode('utf-8', 'replace')}
    except subprocess.TimeoutExpired as e:
        return {'exit': 124, 'output': ((e.stdout or b'') + (e.stderr or b''))[:8000].decode('utf-8', 'replace')}
    except OSError as e:
        return {'exit': None, 'error': str(e)}
def file(target):
    try:
        fd = os.open(target, os.O_PATH)
    except FileNotFoundError:
        return {'path': target, 'exists': False}
    try:
        info = os.fstat(fd)
        data = {'path': target, 'exists': True, 'size': info.st_size, 'mtime': info.st_mtime_ns}
        pinned = '/proc/self/fd/' + str(fd)
        if stat.S_ISREG(info.st_mode):
            with os.fdopen(os.open(pinned, os.O_RDONLY | os.O_NONBLOCK), 'rb') as source:
                content = source.read(8001)
            data.update(kind='file', text=content[:8000].decode('utf-8', 'replace'), truncated=len(content)>8000)
        elif stat.S_ISDIR(info.st_mode):
            with os.scandir(pinned) as entries:
                names = []
                for entry in entries:
                    names.append(entry.name)
                    if len(names)>=81: break
            data.update(kind='directory', entries=sorted(names[:80]), truncated=len(names)>80)
        else:
            data.update(kind='special', text='Device or FIFO contents are not read.')
        return data
    finally:
        os.close(fd)
try:
    if op == 'file':
        result = file(value)
    elif op == 'processes':
        result = command(['/bin/ps', '-eo', 'pid,ppid,stat,etimes,args', '--sort=pid'])
        if result['exit'] != 0: raise RuntimeError('Cannot inspect processes')
        if value:
            result['output'] = '\n'.join(line for line in result['output'].splitlines() if value.casefold() in line.casefold())
    elif op == 'service':
        result = command(['/usr/bin/systemctl', 'show', '--no-pager', value,
            '--property=Id,LoadState,ActiveState,SubState,MainPID,Result,Environment,FragmentPath,DropInPaths'])
        if result['exit'] != 0: raise RuntimeError('Cannot inspect service: '+result['output'])
    elif op == 'network':
        result = {'resolver': file('/etc/resolv.conf'), 'routes': command(['/usr/sbin/ip', 'route'])}
        if value:
            result['directDNS'] = command(['/usr/bin/getent', 'ahosts', __import__('urllib.parse', fromlist=['urlsplit']).urlsplit(value).hostname], 3)
            result['viaProxy'] = command(['/usr/bin/curl', '--head', '--silent', '--show-error', '--proxy', proxy,
                '--connect-timeout', '3', '--max-time', '8', '--max-redirs', '0', '--', value], 10)
    else:
        raise ValueError('Unknown inspection')
    print(json.dumps({'inspection': True, 'op': op, 'result': result}, ensure_ascii=True))
except Exception as e:
    print(json.dumps({'inspection': False, 'error': str(e)}))
    sys.exit(1)
`;

export async function inspectGuest(vm,action,signal){
  const value=action.path??action.service??action.url??action.query??'';
  const result=await vm.ssh(['sudo','-n','/usr/bin/python3','-I','-c',quote(helper),quote(action.op),quote(value),quote(proxyURL)].join(' '),
    {timeout:25000,max:20000,signal});
  if(result.code===0){
    let observed;
    try{observed=JSON.parse(result.stdout.toString());}catch{}
    if(result.truncated||observed?.inspection!==true||observed.op!==action.op)throw Error('现场检查没有返回完整的结构化结果');
  }
  return result;
}
