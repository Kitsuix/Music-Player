const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("musicAPI", {
  importFiles: () => ipcRenderer.invoke("library:import-files"),
  importFolder: () => ipcRenderer.invoke("library:import-folder"),
  pickPlaylistImage: () => ipcRenderer.invoke("playlist:pick-image"),
  revealFile: (filePath) => ipcRenderer.invoke("file:reveal", filePath),
  validatePaths: (filePaths) => ipcRenderer.invoke("file:validate-many", filePaths),
  locateAudio: (previousPath) => ipcRenderer.invoke("file:locate-audio", previousPath),
  updateMediaState: (metadata) => ipcRenderer.send("media:update", metadata),
  mini: {
    open: () => ipcRenderer.invoke("mini:open"),
    close: () => ipcRenderer.send("mini:close"),
    command: (command) => ipcRenderer.send("mini:command", command),
    publishState: (state) => ipcRenderer.send("mini:state", state),
    setAlwaysOnTop: (value) => ipcRenderer.send("window:always-on-top", value),
    onState: (callback) => { const listener=(_event,state)=>callback(state); ipcRenderer.on("mini:state",listener); return()=>ipcRenderer.removeListener("mini:state",listener); },
    onCommand: (callback) => { const listener=(_event,command)=>callback(command); ipcRenderer.on("mini:command",listener); return()=>ipcRenderer.removeListener("mini:command",listener); }
  },
  windowControls: {
    minimize: () => ipcRenderer.send("window:minimize"),
    toggleMaximize: () => ipcRenderer.send("window:toggle-maximize"),
    close: () => ipcRenderer.send("window:close"),
    isMaximized: () => ipcRenderer.invoke("window:is-maximized"),
    onMaximized: (callback) => {
      const listener = (_event, value) => callback(value);
      ipcRenderer.invoke("window:is-maximized").then(callback);
      ipcRenderer.on("window:maximized", listener);
      return () => ipcRenderer.removeListener("window:maximized", listener);
    }
  },
  onMediaCommand: (callback) => {
    const listener = (_event, command) => callback(command);
    ipcRenderer.on("media:command", listener);
    return () => ipcRenderer.removeListener("media:command", listener);
  }
});
