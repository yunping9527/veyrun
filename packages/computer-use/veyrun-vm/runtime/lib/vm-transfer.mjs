/** Bounded regular-file trees transported over the existing guest SSH channel. */
import {guestPath,listGuestFiles} from './vm-files.mjs';
import {quote} from './vm.mjs';

const helper=String.raw`
import base64, ctypes, errno, json, os, shutil, stat, sys, tempfile
mode, target, byte_limit, entry_limit = sys.argv[1:]
byte_limit, entry_limit = int(byte_limit), int(entry_limit)
total = 0

def relative(value):
    if not isinstance(value,str) or '\\' in value or '\x00' in value or value.startswith('/') or any(p in ('.','..','') for p in value.split('/')):
        if value != '': raise ValueError('Invalid relative file path')
    return value

def regular(path):
    fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW)
    if not stat.S_ISREG(os.fstat(fd).st_mode):
        os.close(fd)
        raise ValueError('Only ordinary files and folders can be transferred')
    return os.fdopen(fd,'rb')

if mode == 'export':
    entries = []
    def collect(source, name):
        global total
        if len(entries) >= entry_limit: raise ValueError('Too many files in this transfer')
        info = os.lstat(source)
        if stat.S_ISDIR(info.st_mode):
            entries.append({'path':name,'data':None})
            with os.scandir(source) as children:
                for child in sorted(children,key=lambda x:x.name):
                    relative(child.name)
                    collect(child.path,(name+'/' if name else '')+child.name)
        elif stat.S_ISREG(info.st_mode):
            with regular(source) as stream:
                before = os.fstat(stream.fileno())
                if before.st_size > byte_limit-total: raise ValueError('Transfer exceeds the size limit')
                data = stream.read(byte_limit-total+1)
                after = os.fstat(stream.fileno())
                if len(data)>byte_limit-total: raise ValueError('Transfer exceeds the size limit')
                if (before.st_size,before.st_mtime_ns,before.st_ctime_ns) != (after.st_size,after.st_mtime_ns,after.st_ctime_ns): raise ValueError('File changed during transfer; try again')
                total += len(data)
                entries.append({'path':name,'data':base64.b64encode(data).decode('ascii')})
        else: raise ValueError('Links and special files cannot be transferred; select the original file')
    if target == '/': raise ValueError('Select a file or folder inside the filesystem')
    collect(target,'')
    print(json.dumps({'name':os.path.basename(target),'entries':entries},ensure_ascii=True))
else:
    request = json.load(sys.stdin)
    name, entries = request['name'],request['entries']
    if relative(name) != name or '/' in name or not name: raise ValueError('Invalid file name')
    if not isinstance(entries,list) or not entries or len(entries)>entry_limit: raise ValueError('Invalid file tree')
    seen = set()
    for item in entries:
        item_path = relative(item['path'])
        if item_path in seen: raise ValueError('Duplicate file path')
        seen.add(item_path)
        if item_path and os.path.dirname(item_path) not in seen: raise ValueError('Parent folder must precede its children')
        if item['data'] is not None:
            item['bytes'] = base64.b64decode(item['data'],validate=True)
            total += len(item['bytes'])
            if total>byte_limit: raise ValueError('Transfer exceeds the size limit')
    if entries[0]['path'] != '': raise ValueError('Missing transfer root')
    destination = os.path.join(target,name)
    # Stage inside the destination filesystem. renameat2 refuses every existing target.
    staging = tempfile.mkdtemp(prefix='.veyrun-transfer-',dir=target)
    try:
        root = os.path.join(staging,name)
        for item in entries:
            output = os.path.join(root,item['path']) if item['path'] else root
            if item['data'] is None: os.mkdir(output,0o755)
            else:
                with open(output,'xb') as stream: stream.write(item['bytes'])
        libc = ctypes.CDLL(None,use_errno=True)
        if libc.renameat2(-100,os.fsencode(root),-100,os.fsencode(destination),1) != 0:
            code = ctypes.get_errno()
            if code == errno.EEXIST: raise FileExistsError('A file or folder with this name already exists; rename it before uploading')
            raise OSError(code,os.strerror(code))
        print(json.dumps({'path':destination}))
    finally: shutil.rmtree(staging)
`;

export async function guestDirectory(vm,target,offset,signal,limits){
  if(target===''){
    const home=await vm.ssh('pwd',{signal,timeout:9000,max:4096});
    if(home.code!==0||home.truncated)throw Error('Cannot resolve the guest home directory');
    target=home.stdout.toString().trimEnd();
  }
  target=guestPath(target);
  if(!Number.isSafeInteger(offset)||offset<0)throw Error('Invalid directory offset');
  return {...await listGuestFiles(vm,target,offset,signal),...limits};
}
export async function transferGuest(vm,mode,target,tree,signal,limits){
  target=guestPath(target);signal.throwIfAborted();
  const cap=Math.ceil(limits.maxBytes*4/3)+limits.maxEntries*8192;
  const input=mode==='import'?JSON.stringify(tree):undefined;
  if(input!==undefined&&Buffer.byteLength(input)>cap)throw Error('Transfer exceeds the size limit');
  const result=await vm.ssh(['sudo','-n','/usr/bin/python3','-I','-c',quote(helper),mode,quote(target),limits.maxBytes,limits.maxEntries].join(' '),
    {signal,input,timeout:120000,max:cap});
  if(result.code!==0)throw Error(result.stderr.trim().split('\n').at(-1)||'File transfer failed');
  if(result.truncated)throw Error('Transfer exceeds the size limit');
  return JSON.parse(result.stdout.toString());
}
