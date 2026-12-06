const {contextBridge,ipcRenderer}=require('electron');

contextBridge.exposeInMainWorld('veyrunDesktop',Object.freeze({
  appearance:ipcRenderer.sendSync('veyrun:appearance:get'),
  setAppearance:preference=>ipcRenderer.invoke('veyrun:appearance',preference)
}));
