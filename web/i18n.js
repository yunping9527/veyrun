import english from './locales/en.js';
export const languages=['zh-CN','en'];
export function resolveLanguage(preference='auto',preferred=[]){
  if(languages.includes(preference))return preference;
  for(const language of preferred){
    if(/^zh(?:-|$)/i.test(language))return 'zh-CN';
    if(/^en(?:-|$)/i.test(language))return 'en';
  }
  return 'en';
}
export function languagePreference(){try{return typeof document==='undefined'?'auto':localStorage.getItem('veyrun.language')??'auto';}catch{return 'auto';}}
function systemLanguages(){
  let desktop;
  try{desktop=new URL(location.href).searchParams.get('systemLanguage');}catch{}
  return [...(desktop?[desktop]:[]),...(globalThis.navigator?.languages??[])];
}
export const locale=resolveLanguage(languagePreference(),systemLanguages());
export function t(key,values={}){
  const spaced=typeof key==='string'&&english[key]===undefined&&english[key.trim()]!==undefined?key.replace(key.trim(),english[key.trim()]):undefined;
  const message=locale==='en'?(english[key]??spaced??systemMessage(key)??key):key;
  return String(message).replace(/\{(\d+)\}/g,(match,n)=>values[n]??match);
}
function systemMessage(message){
  if(typeof message!=='string')return null;
  const patterns=[
    [/^最多可创建 (\d+) 台虚拟机（含现有虚拟机）$/,'You can create up to $1 VMs in total (including existing VMs)'],
    [/^(Debian|Kali Linux) 定制镜像尚未就绪$/,'The $1 custom image is not ready'],
    [/^本机可再分配约 (\d+) MiB 内存。请降低内存配置或关闭其他虚拟机。$/,'About $1 MiB RAM is available. Reduce memory or shut down another VM.'],
    [/^虚拟硬盘不能小于定制镜像的 (\d+) GiB$/,'The virtual disk must be at least $1 GiB'],
  ];
  for(const [pattern,result] of patterns)if(pattern.test(message))return message.replace(pattern,result);
  return null;
}
export function translateDOM(root=document){
  for(const node of root.querySelectorAll('[data-i18n]'))node.textContent=t(node.dataset.i18n);
  for(const attribute of ['title','aria-label','placeholder','alt']){
    for(const node of root.querySelectorAll('[data-i18n-'+attribute+']'))node.setAttribute(attribute,t(node.getAttribute('data-i18n-'+attribute)));
  }
  for(const template of root.querySelectorAll('template'))translateDOM(template.content);
}
export function setLanguagePreference(value){
  if(!['auto',...languages].includes(value))throw Error('Unsupported language');
  localStorage.setItem('veyrun.language',value);
}
