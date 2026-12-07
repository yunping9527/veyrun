import {createHash} from 'node:crypto';

// QEMU paints these glyphs on a black scan-out when no display is active.
// Match the exact glyph bitmap, independent of where QEMU centers it.
const inactiveGlyph='9b9f9f2607e7b69950a7b4d359040edb107153a3abf4da33f82f6c339683b358';

export function inspectQemuFrame(ppm,{blackIsInactive=true}={}){
  const header=/^P6\n(\d{1,5}) (\d{1,5})\n255\n/.exec(ppm.subarray(0,40).toString('ascii'));
  if(!header)throw Error('无法读取 QEMU 显示帧');
  const width=+header[1],height=+header[2],pixels=ppm.subarray(header[0].length);
  if(width<1||height<1||pixels.length!==width*height*3)throw Error('QEMU 显示帧不完整');
  let left=width,top=height,right=-1,bottom=-1;
  for(let i=0;i<pixels.length;i+=3){
    if((pixels[i]|pixels[i+1]|pixels[i+2])===0)continue;
    const pixel=i/3,x=pixel%width,y=Math.floor(pixel/width);
    left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
    if(right-left>228||bottom-top>12)return {width,height,active:true};
  }
  if(right<0)return {width,height,active:!blackIsInactive};
  if(right-left===228&&bottom-top===12){
    const hash=createHash('sha256');
    for(let y=top;y<=bottom;y++)hash.update(pixels.subarray((y*width+left)*3,(y*width+right+1)*3));
    if(hash.digest('hex')===inactiveGlyph)return {width,height,active:false};
  }
  return {width,height,active:true};
}

export function jpegSize(jpeg){
  if(!Buffer.isBuffer(jpeg)||jpeg[0]!==255||jpeg[1]!==216)return null;
  for(let i=2;i+8<jpeg.length;){
    if(jpeg[i++]!==255)return null;
    while(jpeg[i]===255)i++;
    const marker=jpeg[i++];
    if(marker===217||marker===218||i+2>jpeg.length)return null;
    const length=jpeg.readUInt16BE(i);
    if(length<2||i+length>jpeg.length)return null;
    if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)&&length>=8){
      const width=jpeg.readUInt16BE(i+5),height=jpeg.readUInt16BE(i+3);
      return width>0&&height>0?{width,height}:null;
    }
    i+=length;
  }
  return null;
}
