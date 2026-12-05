// Small FAT16 seed disk. VFAT long names preserve cloud-init and profile filenames.
// Uses no host tools, so first launch also works on a clean Windows installation.
import fs from 'node:fs/promises';

export function seedDisk(files,label='VEYRUN_SEED'){
  if(!/^[A-Z0-9_]{1,11}$/.test(label))throw Error('Invalid seed volume label');
  const sectors=16384,fatSectors=64,rootEntries=512,rootSectors=32,dataStart=1+2*fatSectors+rootSectors;
  const disk=Buffer.alloc(sectors*512),boot=disk.subarray(0,512);
  boot.set([0xeb,0x3c,0x90]);boot.write('VEYRUN  ',3);boot.writeUInt16LE(512,11);boot[13]=1;boot.writeUInt16LE(1,14);boot[16]=2;
  boot.writeUInt16LE(rootEntries,17);boot.writeUInt16LE(sectors,19);boot[21]=0xf8;boot.writeUInt16LE(fatSectors,22);
  boot.writeUInt16LE(32,24);boot.writeUInt16LE(64,26);boot[36]=0x80;boot[38]=0x29;boot.writeUInt32LE(0x56455952,39);
  boot.write(label.padEnd(11),43);boot.write('FAT16   ',54);boot.writeUInt16LE(0xaa55,510);
  const fat=disk.subarray(512,512+fatSectors*512),directory=disk.subarray((1+2*fatSectors)*512,dataStart*512);
  fat.writeUInt16LE(0xfff8,0);fat.writeUInt16LE(0xffff,2);
  directory.write(label.padEnd(11),0);directory[11]=8;
  let entry=1,cluster=2,index=0;
  for(const [name,content] of Object.entries(files)){
    if(!/^[a-zA-Z0-9._-]{1,120}$/.test(name)||name==='.'||name==='..')throw Error('Invalid seed filename');
    const data=Buffer.from(content),short=('V'+String(++index).padStart(7,'0')+'DAT'),chars=[...Buffer.from(name+'\0','utf16le')];
    let checksum=0;for(const byte of Buffer.from(short))checksum=(((checksum&1)?128:0)+(checksum>>1)+byte)&255;
    const count=Math.ceil(chars.length/26);
    for(let n=count;n>0;n--){
      const record=directory.subarray(entry++*32,entry*32);record.fill(255);record[0]=n|(n===count?64:0);record[11]=15;record[12]=0;record[13]=checksum;record.writeUInt16LE(0,26);
      const positions=[1,3,5,7,9,14,16,18,20,22,24,28,30];
      positions.forEach((p,i)=>{const at=(n-1)*26+i*2;record[p]=chars[at]??255;record[p+1]=chars[at+1]??255;});
    }
    if(entry>=rootEntries)throw Error('Too many seed files');
    const record=directory.subarray(entry++*32,entry*32);record.write(short,0);record[11]=32;
    const clusters=Math.ceil(data.length/512);if(cluster+clusters>sectors-dataStart+2)throw Error('Seed disk is too large');
    record.writeUInt16LE(clusters?cluster:0,26);record.writeUInt32LE(data.length,28);
    data.copy(disk,(dataStart+cluster-2)*512);
    for(let n=0;n<clusters;n++,cluster++)fat.writeUInt16LE(n===clusters-1?0xffff:cluster+1,cluster*2);
  }
  fat.copy(disk,512+fatSectors*512);return disk;
}
export const writeSeedDisk=async(file,files,label)=>fs.writeFile(file,seedDisk(files,label),{mode:0o600});
