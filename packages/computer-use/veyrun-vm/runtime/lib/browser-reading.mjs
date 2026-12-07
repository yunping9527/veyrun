// This function is serialized and evaluated inside the selected browser tab.
// The model supplies a bounded literal to find or a bounded number of viewports to scroll.
export function readPage({find,scroll}={}){
  if(scroll)window.scrollBy({left:0,top:Math.round(innerHeight*.82)*scroll,behavior:'instant'});
  const root=document.querySelector('#mw-content-text')??document.querySelector('main, [role="main"]')??document.body;
  const normalize=text=>text.replace(/\s+/g,' ').trim();
  const source=root?.innerText??'';
  const text=normalize(source.slice(0,160_000));
  const page=document.scrollingElement;
  const max=Math.max(0,(page?.scrollHeight??0)-innerHeight);
  const top=Math.round(window.scrollY);
  const reading={position:top,maximum:max,atStart:top<=1,atEnd:top>=max-1};
  const blocks=root?.querySelectorAll('h1,h2,h3,h4,p,li,pre,dt,dd,td,figcaption')??[];
  const visible=[];
  for(let i=0;i<Math.min(blocks.length,9000);i++){
    const node=blocks[i],rect=node.getBoundingClientRect();
    if(!rect.width||!rect.height||rect.bottom<=0||rect.top>=innerHeight||
      rect.right<=0||rect.left>=innerWidth||getComputedStyle(node).visibility!=='visible')continue;
    const block=normalize(node.innerText??'').slice(0,600);
    if(block&&!visible.includes(block))visible.push(block);
    if(visible.length>=18)break;
  }
  reading.visibleText=visible.join('\n').slice(0,2800)||(!max?text.slice(0,1000):'');
  if(find){
    const literal=normalize(find);
    const escaped=literal.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    const matches=[];
    if(escaped)for(const match of text.matchAll(new RegExp(escaped,'giu'))){
      matches.push(text.slice(Math.max(0,match.index-85),match.index+literal.length+125));
      if(matches.length===12)break;
    }
    reading.find={query:literal,matches,truncated:source.length>160_000||matches.length===12};
  }
  return reading;
}
