"""Publish only a matching, checked remote macOS build; never overwrite a public release."""
import hashlib,json,os,pathlib,subprocess,zipfile
root=pathlib.Path.cwd();folder=root/'dist/macos-release';tag='v0.3.0-macos-preview.1'
if not os.environ.get('CI'):raise RuntimeError('Publishing runs only on CI')
report=json.loads((folder/'macos-check-report.json').read_text())
revision=subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()
if not report.get('passed') or report.get('platform')!='darwin' or report.get('arch')!='arm64' or len(report.get('checks',[]))<18:raise RuntimeError('Incomplete installed-app checks')
if report.get('freshPhysicalMacTested') is not False or report.get('guestOperationRetested') is not False:raise RuntimeError('Validation scope must be explicit')
manifest=json.loads((folder/'desktop-download.json').read_text())
if manifest.get('assetBase')!=f'https://github.com/{os.environ["GH_REPO"]}/releases/download/{tag}/':raise RuntimeError('Release URL differs')
for part in manifest['parts']:
    file=folder/part['filename']
    if file.name!=part['filename'] or file.stat().st_size!=part['bytes'] or hashlib.file_digest(file.open('rb'),'sha256').hexdigest()!=part['sha256']:raise RuntimeError('Part verification failed')
version=json.loads((root/'package.json').read_text())['version']
with zipfile.ZipFile(folder/f'Veyrun-{version}-macOS-Downloader.zip','w',zipfile.ZIP_DEFLATED) as archive:
    for name in ['Open-Veyrun-Installer.command','desktop-download.json',manifest['checksums']]:
        data=(folder/name).read_bytes();info=zipfile.ZipInfo(name);info.create_system=3;info.external_attr=(0o100755 if name.endswith('.command') else 0o100644)<<16;info.compress_type=zipfile.ZIP_DEFLATED;archive.writestr(info,data)
subprocess.run(['git','archive','--format=tar.gz','--prefix=veyrun/','-o',str(folder/f'Veyrun-{version}-source.tar.gz'),'HEAD'],check=True)
(folder/'build-provenance.json').write_text(json.dumps({'format':1,'revision':revision,'version':version,'tag':tag,'run':f'https://github.com/{os.environ["GH_REPO"]}/actions/runs/{os.environ["GITHUB_RUN_ID"]}','bootstrap':json.loads((root/'desktop/macos-bootstrap.json').read_text()),'thirdPartySources':'https://github.com/yunping9527/veyrun/releases/tag/v0.2.0'},indent=2)+'\n')
files=sorted(f for f in folder.iterdir() if f.is_file() and f.name!='SHA256SUMS')
(folder/'SHA256SUMS').write_text('\n'.join(hashlib.file_digest(file.open('rb'),'sha256').hexdigest()+'  '+file.name for file in files)+'\n')
notes=root/'docs/macos-release-notes.md'
existing=subprocess.run(['gh','release','view',tag,'--json','isDraft,targetCommitish'],capture_output=True,text=True)
if existing.returncode==0:
    state=json.loads(existing.stdout)
    if not state['isDraft']:raise RuntimeError('Refusing to replace a public release')
    if state['targetCommitish']!=revision:raise RuntimeError('Draft belongs to another revision')
else:subprocess.run(['gh','release','create',tag,'--draft','--prerelease','--target',revision,'--title','macOS preview — redesigned desktop and themes','--notes-file',str(notes)],check=True)
for file in sorted(folder.iterdir()):
    if file.is_file():subprocess.run(['gh','release','upload',tag,str(file),'--clobber'],check=True)
remote={a['name']:a for a in json.loads(subprocess.check_output(['gh','release','view',tag,'--json','assets'],text=True))['assets']}
local={f.name:f for f in folder.iterdir() if f.is_file()}
if set(remote)!=set(local):raise RuntimeError('Unexpected or missing draft assets')
for name,file in local.items():
    if remote[name]['size']!=file.stat().st_size or remote[name].get('digest')!='sha256:'+hashlib.file_digest(file.open('rb'),'sha256').hexdigest():raise RuntimeError('Remote upload verification failed: '+name)
subprocess.run(['gh','release','edit',tag,'--draft=false','--prerelease','--latest=false'],check=True)
print('Published verified macOS preview:',tag)
