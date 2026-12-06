// Run before the stylesheet so a saved appearance is applied on the first frame.
(() => {
  const key='veyrun.appearance',valid=value=>['auto','light','dark'].includes(value);
  const media=window.matchMedia('(prefers-color-scheme: dark)');
  const query=new URL(location.href).searchParams;
  let preference='auto';
  try {const saved=localStorage.getItem(key);if(valid(saved))preference=saved;} catch {}
  if(query.get('desktop')==='1'&&valid(window.veyrunDesktop?.appearance))preference=window.veyrunDesktop.appearance;
  function apply(){
    const theme=preference==='auto'?(media.matches?'dark':'light'):preference;
    document.documentElement.dataset.theme=theme;
    document.documentElement.style.colorScheme=theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content',theme==='dark'?'#181818':'#ffffff');
    window.dispatchEvent(new CustomEvent('veyrun:appearance',{detail:{preference,theme}}));
  }
  function syncDesktop(){
    try {window.veyrunDesktop?.setAppearance(preference)?.catch(()=>{});} catch {}
  }
  window.veyrunAppearance=Object.freeze({
    get preference(){return preference;},
    set(value){
      if(!valid(value))return;
      preference=value;
      try {localStorage.setItem(key,value);} catch {}
      apply();syncDesktop();
    }
  });
  media.addEventListener('change',()=>{if(preference==='auto')apply();});
  window.addEventListener('storage',event=>{
    if(event.key!==key&&event.key!==null)return;
    preference=valid(event.newValue)?event.newValue:'auto';apply();syncDesktop();
  });
  apply();syncDesktop();
})();
