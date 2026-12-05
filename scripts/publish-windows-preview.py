"""Publish only after the matching Windows build and smoke checks succeeded."""
import hashlib,json,os,pathlib,shutil,subprocess,zipfile
root=pathlib.Path.cwd();folder=root/'dist/windows-release';tag='v0.3.0-windows-preview.1'
report=json.loads((folder/'windows-check-report.json').read_text())
if not report.get('passed') or report.get('platform')!='win32' or len(report.get('checks',[]))<22:raise RuntimeError('Incomplete Windows checks')
if report.get('physicalWindowsTested') is not False:raise RuntimeError('Physical testing statement is missing')
with zipfile.ZipFile(folder/'Veyrun-Windows-Experimental-Downloader.zip','w',zipfile.ZIP_DEFLATED) as archive:
    for name in ['Download-Veyrun-Windows.cmd','Download-Veyrun-Windows.ps1']:
        archive.write(folder/name,name)
# Every release asset stays below GitHub's individual asset-size limit.
for source_folder in [root/'dist/source-debian',root/'dist/source-kali',root/'dist/native-sources']:
    for file in sorted(source_folder.iterdir()):
        if not file.is_file():continue
        if file.name=='package-index.json':
            shutil.copyfile(file,folder/(source_folder.name+'-package-index.json'));continue
        if file.stat().st_size<1024**3:shutil.copyfile(file,folder/file.name);continue
        with file.open('rb') as stream:
            index=1
            while data:=stream.read(512*1024**2):
                (folder/(file.name+'.part'+str(index).zfill(2))).write_bytes(data);index+=1
subprocess.run(['git','archive','--format=tar.gz','--prefix=veyrun/','-o',str(folder/'Veyrun-Windows-Preview-source.tar.gz'),'HEAD'],check=True)
files=sorted(f for f in folder.iterdir() if f.is_file() and f.name!='SHA256SUMS-Windows')
checksums=[]
for file in files:checksums.append(hashlib.file_digest(file.open('rb'),'sha256').hexdigest()+'  '+file.name)
(folder/'SHA256SUMS-Windows').write_text('\n'.join(checksums)+'\n')
notes=root/'docs/windows-release-notes.md'
revision=subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()
current=subprocess.run(['gh','release','view',tag,'--json','isDraft'],capture_output=True,text=True)
if current.returncode==0:
    if not json.loads(current.stdout)['isDraft']:raise RuntimeError('Refusing to replace a public release')
else:
    subprocess.run(['gh','release','create',tag,'--draft','--prerelease','--target',revision,'--title','Windows x64 experimental preview','--notes-file',str(notes)],check=True)
for file in sorted(folder.iterdir()):
    if file.is_file():subprocess.run(['gh','release','upload',tag,str(file),'--clobber'],check=True)
assets=json.loads(subprocess.check_output(['gh','release','view',tag,'--json','assets'],text=True))['assets']
remote={a['name']:a for a in assets}
for file in folder.iterdir():
    if not file.is_file():continue
    digest='sha256:'+hashlib.file_digest(file.open('rb'),'sha256').hexdigest()
    if remote.get(file.name,{}).get('digest')!=digest or remote[file.name]['size']!=file.stat().st_size:raise RuntimeError('Upload verification failed: '+file.name)
subprocess.run(['gh','release','edit',tag,'--draft=false','--prerelease','--latest=false'],check=True)
print('Published verified experimental Windows release:',tag)
