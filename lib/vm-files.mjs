import path from 'node:path';
import {quote} from './vm.mjs';

export const outputPath='/home/robot/output';
export const fileLimit=100*1024*1024;
const pageSize=200;

// The path is interpreted only by the guest. O_PATH pins the download target before
// checking its type, so a device or FIFO cannot be opened for reading as root.
const helper=String.raw`
import json, os, stat, sys

action, target, number, size = sys.argv[1:]
try:
    if action == 'list':
        offset, size = int(number), int(size)
        with os.scandir(target) as directory:
            items = []
            for entry in directory:
                try:
                    kind = ('directory' if entry.is_dir() else 'file' if entry.is_file()
                            else 'link' if entry.is_symlink() else 'other')
                except OSError:
                    kind = 'link' if entry.is_symlink() else 'other'
                try:
                    entry.name.encode('utf-8')
                except UnicodeEncodeError:
                    kind = 'unknown'
                items.append((entry.name, kind))
        items.sort(key=lambda x: (x[1] != 'directory', x[0].casefold(), x[0]))
        end = offset + size
        print(json.dumps({'items': [{'name': name, 'kind': kind} for name, kind in items[offset:end]],
                          'nextOffset': end if end < len(items) else None}))
    else:
        limit = int(size)
        fd = os.open(target, os.O_PATH)
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode):
            sys.exit(6)
        if info.st_size > limit:
            sys.exit(7)
        source_fd = os.open('/proc/self/fd/' + str(fd), os.O_RDONLY | os.O_NONBLOCK)
        with os.fdopen(source_fd, 'rb') as source:
            remaining = limit + 1
            while remaining:
                data = source.read(min(remaining, 128 * 1024))
                if data is None:
                    sys.exit(8)
                if not data:
                    break
                sys.stdout.buffer.write(data)
                remaining -= len(data)
except FileNotFoundError:
    sys.exit(3)
except NotADirectoryError:
    sys.exit(4)
except PermissionError:
    sys.exit(5)
except OSError:
    sys.exit(8)
`;

export function guestPath(value) {
  if(typeof value!=='string'||!value.startsWith('/')||value.includes('\0')||Buffer.byteLength(value)>4095)
    throw Error('请输入有效的虚拟机绝对路径');
  return path.posix.normalize(value).replace(/\/$/,'')||'/';
}

async function readGuest(vm,action,target,number,size,options) {
  const args=['sudo','-n','/usr/bin/python3','-I','-c',quote(helper),action,quote(target),number,size];
  const r=await vm.ssh(args.join(' '),options);
  if(r.code!==0) {
    throw Error(({
      3:'找不到这个路径',4:'这个路径不是目录',5:'虚拟机拒绝读取',
      6:'只能下载普通文件',7:'文件超出读取上限',8:'虚拟机无法读取这个路径'
    })[r.code]??'无法读取虚拟机文件');
  }
  return r;
}

export async function listGuestFiles(vm,target,offset,signal) {
  const r=await readGuest(vm,'list',target,offset,pageSize,{timeout:9000,max:400_000,signal});
  if(r.truncated)throw Error('目录列表过大');
  return {path:target,...JSON.parse(r.stdout.toString())};
}

export async function downloadGuestFile(vm,target,signal,limit=fileLimit) {
  const r=await readGuest(vm,'download',target,0,limit,{timeout:45_000,max:limit+1,signal});
  if(r.stdout.length>limit||r.truncated)throw Error(limit===fileLimit?'单个文件下载上限为 100 MB':'文件超出读取上限');
  return r.stdout;
}

// File verification never runs a model-provided command. O_PATH avoids opening devices and FIFOs.
const probeFile=String.raw`
import hashlib, json, os, stat, sys
target, expected = sys.argv[1:]
try:
    if expected in ('exists', 'absent'):
        os.lstat(target)
        print(json.dumps({'observed': 'exists'}))
    else:
        fd = os.open(target, os.O_PATH)
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_size > 64 * 1024 * 1024:
            print(json.dumps({'observed': 'unavailable'}))
        else:
            rd = os.open('/proc/self/fd/' + str(fd), os.O_RDONLY | os.O_NONBLOCK)
            with os.fdopen(rd, 'rb') as source:
                digest = hashlib.sha256()
                remaining = info.st_size
                while remaining:
                    block = source.read(min(remaining, 128 * 1024))
                    if not block: break
                    remaining -= len(block)
                    digest.update(block)
                after = os.fstat(source.fileno())
                stable = not remaining and (info.st_size, info.st_mtime_ns, info.st_ctime_ns) == (after.st_size, after.st_mtime_ns, after.st_ctime_ns)
                print(json.dumps({'observed': digest.hexdigest() if stable else 'unavailable'}))
except FileNotFoundError:
    print(json.dumps({'observed': 'absent'}))
except OSError:
    print(json.dumps({'observed': 'unavailable'}))
`;

export async function verifyGuestFile(vm,{path,expect,sha256},signal){
  const target=guestPath(path);
  const r=await vm.ssh(['sudo','-n','/usr/bin/python3','-I','-c',quote(probeFile),quote(target),quote(expect)].join(' '),
    {timeout:12_000,max:500,signal});
  if(r.code!==0||r.truncated)throw Error('暂时无法核对该文件');
  const {observed}=JSON.parse(r.stdout.toString());
  if(!['exists','absent','unavailable'].includes(observed)&&!/^[0-9a-f]{64}$/.test(observed??''))throw Error('虚拟机返回的核对结果无效');
  return {path:target,expect,observed,match:observed===(expect==='sha256'?sha256:expect),source:'vm'};
}
