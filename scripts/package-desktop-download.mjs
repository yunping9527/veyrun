import fs from 'node:fs/promises';
import path from 'node:path';
import {createReadStream} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {hashFile} from '../lib/image-bundles.mjs';

const quote=value=>"'"+String(value).replaceAll("'","'\\''")+"'";

// GitHub release assets must each be smaller than 2 GiB.
export async function packageDesktopDownload(input,out,{partBytes=1900*1024**2,assetBase=null}={}){
  if(!Number.isSafeInteger(partBytes)||partBytes<1||partBytes>=2*1024**3)throw Error('Invalid release part size');
  if(assetBase){
    const url=new URL(assetBase);
    if(url.protocol!=='https:'&&!(url.protocol==='http:'&&url.hostname==='127.0.0.1')||url.username||url.password||url.search||url.hash)throw Error('Invalid asset base URL');
    assetBase=url.href.replace(/\/?$/,'/');
  }
  input=path.resolve(input);out=path.resolve(out);
  const name=path.basename(input);
  if(!/^[A-Za-z0-9._-]+\.dmg$/.test(name))throw Error('Expected a DMG with a portable filename');
  const source=await fs.stat(input);
  if(!source.isFile()||!source.size)throw Error('Empty or missing DMG');
  await fs.mkdir(out,{recursive:true});
  const parts=[],whole=createHash('sha256');let handle,part,hash,remaining=0;
  async function finish(){
    if(!handle)return;
    await handle.close();handle=null;part.sha256=hash.digest('hex');parts.push(part);
  }
  try{
    for await(const chunk of createReadStream(input)){
      whole.update(chunk);let offset=0;
      while(offset<chunk.length){
        if(!handle){
          part={filename:name+'.part'+String(parts.length+1).padStart(2,'0'),bytes:0};
          handle=await fs.open(path.join(out,part.filename),'wx');hash=createHash('sha256');remaining=partBytes;
        }
        const bytes=chunk.subarray(offset,offset+Math.min(remaining,chunk.length-offset));
        // FileHandle.write can return a short write.
        let written=0;
        while(written<bytes.length){const result=await handle.write(bytes,written,bytes.length-written);if(!result.bytesWritten)throw Error('Short release write');written+=result.bytesWritten;}
        hash.update(bytes);part.bytes+=bytes.length;remaining-=bytes.length;offset+=bytes.length;
        if(!remaining)await finish();
      }
    }
    await finish();
  }catch(error){await handle?.close().catch(()=>{});throw error;}
  const sha256=whole.digest('hex');
  for(const entry of parts)if(await hashFile(path.join(out,entry.filename))!==entry.sha256)throw Error('Part verification failed');
  const checks=name+'.parts.sha256',command='Open-Veyrun-Installer.command';
  await fs.writeFile(path.join(out,checks),parts.map(p=>p.sha256+'  '+p.filename).join('\n')+'\n');
  const download=assetBase?`
download_part() {
  local file="$1" expected="$2" url="$3"
  if [[ -f "$file" ]] && printf '%s  %s\\n' "$expected" "$file" | /usr/bin/shasum -a 256 -c - >/dev/null 2>&1; then return; fi
  printf 'Downloading %s\\n' "$file"
  /usr/bin/curl --fail --location --show-error --silent --retry 3 --connect-timeout 20 --output "$file.download" "$url"
  printf '%s  %s\\n' "$expected" "$file.download" | /usr/bin/shasum -a 256 -c -
  /bin/mv -f -- "$file.download" "$file"
}
pids=()
${parts.map((p,i)=>`download_part ${quote(p.filename)} ${quote(p.sha256)} ${quote(assetBase+p.filename)} &\npids+=($!)\n${(i+1)%4===0||i===parts.length-1?'for pid in $pids; do wait "$pid"; done\npids=()':''}`).join('\n')}
` : '';
  const script=`#!/bin/zsh
set -eu
cd -- "$(dirname -- "$0")"
output=${quote(name)}
check_existing() { printf '%s  %s\\n' ${quote(sha256)} "$output" | /usr/bin/shasum -a 256 -c -; }
if [[ -e "$output" ]]; then
  check_existing || { printf '\\nExisting installer differs; move it aside and retry.\\n'; exit 1; }
  [[ "\${1:-}" == '--no-open' ]] || /usr/bin/open "$output"
  exit 0
fi
${download}
${parts.map(p=>`printf '%s  %s\\n' ${quote(p.sha256)} ${quote(p.filename)} | /usr/bin/shasum -a 256 -c -`).join('\n')}
temporary=$(/usr/bin/mktemp "$output.partial.XXXXXX")
trap '/bin/rm -f -- "$temporary"' EXIT
/bin/cat ${parts.map(p=>quote(p.filename)).join(' ')} > "$temporary"
printf '%s  %s\\n' ${quote(sha256)} "$temporary" | /usr/bin/shasum -a 256 -c -
/bin/mv -n -- "$temporary" "$output"
check_existing
printf '\\nVerified. Opening the Veyrun installer.\\n'
[[ "\${1:-}" == '--no-open' ]] || /usr/bin/open "$output"
`;
  await fs.writeFile(path.join(out,command),script,{mode:0o755});
  await fs.chmod(path.join(out,command),0o755);
  const manifest={format:1,filename:name,bytes:source.size,sha256,parts,command,checksums:checks,...(assetBase?{assetBase}:{})};
  await fs.writeFile(path.join(out,'desktop-download.json'),JSON.stringify(manifest,null,2)+'\n');
  return manifest;
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const {version}=JSON.parse(await fs.readFile('package.json','utf8'));
  const input=process.argv[2]??`dist/desktop/Veyrun-${version}-arm64-offline.dmg`;
  console.log(JSON.stringify(await packageDesktopDownload(input,process.argv[3]??'dist/download',{
    ...(process.env.VEYRUN_DOWNLOAD_PART_BYTES?{partBytes:Number(process.env.VEYRUN_DOWNLOAD_PART_BYTES)}:{}),
    assetBase:process.env.VEYRUN_DOWNLOAD_ASSET_BASE??null
  }),null,2));
}
