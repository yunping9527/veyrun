"""Run in the disposable build root with the same signed apt indexes as binaries."""
import concurrent.futures,json,pathlib,subprocess
rows=subprocess.check_output(['dpkg-query','-W','-f=${binary:Package}\t${Version}\t${source:Package}\t${source:Version}\n'],text=True)
packages=[]
for row in rows.splitlines():
    binary,version,source,source_version=row.split('\t')
    packages.append(dict(binary=binary,version=version,source=source,sourceVersion=source_version))
root=pathlib.Path('/var/lib/veyrun-source-mirror')
(pathlib.Path('/usr/share/veyrun')).mkdir(parents=True,exist_ok=True)
pathlib.Path('/usr/share/veyrun/package-index.json').write_text(json.dumps(packages,indent=2)+'\n')
def download(item):
    name,version=item
    directory=root/(name+'_'+version.replace(':','_'))
    directory.mkdir(parents=True,exist_ok=True)
    subprocess.run(['apt-get','-o','Acquire::Retries=4','source','--download-only','--only-source',name+'='+version],cwd=directory,check=True,stdout=subprocess.DEVNULL)
    if not list(directory.glob('*.dsc')):raise RuntimeError('Source descriptor missing: '+name)
with concurrent.futures.ThreadPoolExecutor(max_workers=6) as executor:
    list(executor.map(download,sorted({(p['source'],p['sourceVersion']) for p in packages})))
(root/'package-index.json').write_text(json.dumps(packages,indent=2)+'\n')
print('Mirrored corresponding sources for',len(packages),'binary packages',flush=True)
