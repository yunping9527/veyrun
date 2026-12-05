"""Stage native runtime dependencies and mirror their exact MSYS2 source packages."""
import hashlib,json,os,pathlib,re,shutil,subprocess,urllib.request,concurrent.futures,zipfile,xml.etree.ElementTree as ET
root=pathlib.Path.cwd();prefix=pathlib.Path(os.environ.get('MSYS_UCRT64','C:/msys64/ucrt64'))
out=root/'dist/runtime';out.mkdir(parents=True,exist_ok=True)
(out/'bin').mkdir(exist_ok=True)
sources=root/'dist/windows-sources';sources.mkdir(parents=True,exist_ok=True)
run=lambda args:subprocess.check_output(args,text=True,timeout=120).strip()
objdump=str(prefix/'bin/objdump.exe')
# GLib launches these helpers dynamically when QEMU redirects a guestfwd child.
# They do not appear in the PE import table, like the SDL entry-point library.
spawn_helpers=[file.name for file in (prefix/'bin').glob('gspawn-win64-helper*.exe')]
if not spawn_helpers:raise RuntimeError('GLib Windows spawn helpers are missing')
pending=['qemu-system-x86_64.exe','qemu-img.exe','openssl.exe','SDL3.dll',*spawn_helpers];copied=set();owners=set()
pacman=str(prefix.parent/'usr/bin/pacman.exe')
def owner(file):
    msys='/ucrt64/'+str(file.relative_to(prefix)).replace('\\','/')
    owners.add(run([pacman,'-Qoq',msys]))
while pending:
    name=pending.pop();key=name.lower()
    if key in copied:continue
    file=prefix/'bin'/name
    if not file.exists():
        # Windows system DLLs are provided by the OS, never copied from the builder.
        if (pathlib.Path(os.environ['SystemRoot'])/'System32'/name).exists() or key.startswith(('api-ms-','ext-ms-')):continue
        raise RuntimeError('Missing native dependency: '+name)
    shutil.copy2(file,out/'bin'/name);copied.add(key);owner(file)
    pending.extend(re.findall(r'DLL Name:\s*(\S+)',run([objdump,'-p',str(file)])))
modules=prefix/'lib/qemu'
if modules.exists():
    shutil.copytree(modules,out/'lib/qemu',dirs_exist_ok=True)
    for module in modules.rglob('*.dll'):
        owner(module)
        pending.extend(re.findall(r'DLL Name:\s*(\S+)',run([objdump,'-p',str(module)])))
    while pending:
        name=pending.pop();key=name.lower()
        if key in copied:continue
        file=prefix/'bin'/name
        if not file.exists():
            if (pathlib.Path(os.environ['SystemRoot'])/'System32'/name).exists() or key.startswith(('api-ms-','ext-ms-')):continue
            raise RuntimeError('Missing module dependency: '+name)
        shutil.copy2(file,out/'bin'/name);copied.add(key);owner(file)
        pending.extend(re.findall(r'DLL Name:\s*(\S+)',run([objdump,'-p',str(file)])))
(out/'share/qemu').mkdir(parents=True,exist_ok=True)
for pattern in ['bios*.bin','vgabios*.bin','*.rom','linuxboot*.bin','kvmvapic.bin','multiboot.bin']:
    for firmware in (prefix/'share/qemu').glob(pattern):shutil.copy2(firmware,out/'share/qemu'/firmware.name)
shutil.copytree(prefix/'share/qemu/keymaps',out/'share/qemu/keymaps',dirs_exist_ok=True)
owner(prefix/'share/qemu/bios-256k.bin')
manifest=[]
# setup-msys2 removes its download cache after installation. Restore the exact
# signed binary packages to read .PKGINFO rather than guessing split pkgbase names.
run([pacman,'-Sw','--noconfirm',*sorted(owners)])
for package in sorted(owners):
    fields={}
    for line in run([pacman,'-Qi',package]).splitlines():
        if ':' in line:
            key,value=line.split(':',1);fields[key.strip()]=value.strip()
    version=fields['Version'];base=re.sub(r'^mingw-w64-ucrt-x86_64-','mingw-w64-',package)
    # Runtime package names can be split packages; read their actual pkgbase.
    # Read pkgbase from the signed package archive, including split packages.
    archives=list((prefix.parent/'var/cache/pacman/pkg').glob(package+'-'+version+'-*.pkg.tar.*'))
    archive=next((p for p in archives if not str(p).endswith('.sig')),None)
    if not archive:raise RuntimeError('Missing signed package archive: '+package)
    pkginfo=run(['tar.exe','-xOf',str(archive),'.PKGINFO'])
    match=re.search(r'^pkgbase = (.+)$',pkginfo,re.M)
    if match:base=match[1]
    filename=base+'-'+version+'.src.tar.zst'
    manifest.append(dict(package=package,version=version,source='https://mirror.msys2.org/mingw/sources/'+filename,filename=filename))
    for license_name in [package,re.sub(r'^mingw-w64-ucrt-x86_64-','',package)]:
        license_dir=prefix/'share/licenses'/license_name
        if license_dir.exists():shutil.copytree(license_dir,out/'licenses'/package,dirs_exist_ok=True)
def download(item):
    dest=sources/item['filename']
    if not dest.exists():
        with urllib.request.urlopen(item['source'],timeout=180) as response,dest.open('wb') as target:shutil.copyfileobj(response,target)
    item['sha256']=hashlib.file_digest(dest.open('rb'),'sha256').hexdigest()
    print('Mirrored',item['filename'],flush=True)
unique={m['filename']:m for m in manifest}
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as executor:list(executor.map(download,unique.values()))
for item in manifest:item['sha256']=unique[item['filename']]['sha256']
(sources/'msys2-packages.json').write_text(json.dumps(manifest,indent=2)+'\n')
(out/'licenses').mkdir(exist_ok=True)
(out/'licenses/msys2-packages.json').write_text(json.dumps(manifest,indent=2)+'\n')
# Pinned official portable SSH client. No service installation or Windows optional feature is needed.
ssh_url='https://github.com/PowerShell/Win32-OpenSSH/releases/download/10.4.0.0p1-Preview/OpenSSH-Win64.zip'
ssh_zip=root/'.local/OpenSSH-Win64.zip';ssh_zip.parent.mkdir(exist_ok=True)
urllib.request.urlretrieve(ssh_url,ssh_zip)
if hashlib.file_digest(ssh_zip.open('rb'),'sha256').hexdigest()!='b67ff8becd203502190ec42ac7787c24c2cd3325ed7700485fe7a1c83d2a7957':raise RuntimeError('OpenSSH checksum mismatch')
with zipfile.ZipFile(ssh_zip) as archive:
    for name in archive.namelist():
        if name.endswith('/'):continue
        target=out/'ssh'/pathlib.PurePosixPath(name).name;target.parent.mkdir(exist_ok=True)
        target.write_bytes(archive.read(name))
(out/'licenses/openssh.json').write_text(json.dumps(dict(url=ssh_url,license='BSD / MIT; see included license files',source='https://github.com/PowerShell/openssh-portable/tree/v10.4.0.0'),indent=2))
# MSYS2's QEMU uses the Win32 ANSI argv interface. Opt into UTF-8 per executable
# so Chinese account / data-directory names do not become question marks.
# Preserve the upstream manifest and add only the documented activeCodePage flag.
sdk=pathlib.Path(os.environ.get('ProgramFiles(x86)','C:/Program Files (x86)'))/'Windows Kits/10/bin'
mt=next(iter(sorted(sdk.glob('*/x64/mt.exe'),reverse=True)),None)
if not mt:raise RuntimeError('Windows SDK manifest tool is missing')
for name in ['qemu-system-x86_64.exe','qemu-img.exe','openssl.exe']:
    exe=out/'bin'/name;manifest_file=root/'.local'/(name+'.manifest')
    extract=subprocess.run([str(mt),'-nologo','-inputresource:'+str(exe)+';#1','-out:'+str(manifest_file)],capture_output=True)
    if extract.returncode==0:tree=ET.parse(manifest_file).getroot()
    else:tree=ET.fromstring('<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0"/>')
    asm='urn:schemas-microsoft-com:asm.v3';setting='http://schemas.microsoft.com/SMI/2019/WindowsSettings'
    application=tree.find('{'+asm+'}application')
    if application is None:application=ET.SubElement(tree,'{'+asm+'}application')
    settings=application.find('{'+asm+'}windowsSettings')
    if settings is None:settings=ET.SubElement(application,'{'+asm+'}windowsSettings')
    page=settings.find('{'+setting+'}activeCodePage')
    if page is None:page=ET.SubElement(settings,'{'+setting+'}activeCodePage')
    page.text='UTF-8'
    ET.ElementTree(tree).write(manifest_file,encoding='utf-8',xml_declaration=True)
    subprocess.run([str(mt),'-nologo','-manifest',str(manifest_file),'-outputresource:'+str(exe)+';#1'],check=True)
    shutil.copyfile(manifest_file,out/'licenses'/(name+'.manifest'))
environment={**os.environ,'PATH':str(out/'bin')+os.pathsep+os.environ['PATH']}
qemu=run([str(out/'bin/qemu-img.exe'),'--version']).splitlines()[0]
openssl=run([str(out/'bin/openssl.exe'),'version'])
files=[dict(path=str(f.relative_to(out)).replace('\\','/'),sha256=hashlib.file_digest(f.open('rb'),'sha256').hexdigest()) for f in sorted(out.rglob('*')) if f.is_file()]
(out/'runtime.json').write_text(json.dumps(dict(format=1,platform='win32',arch='x64',qemu=qemu,openssl=openssl,files=files),indent=2)+'\n')
print('Packaged Windows runtime:',len(files),'files')
