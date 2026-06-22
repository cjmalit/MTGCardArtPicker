const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("mtgApp", {
  searchPrints: (cardName) => ipcRenderer.invoke("scryfall:searchPrints", cardName),
  chooseFolder: () => ipcRenderer.invoke("dialog:chooseFolder"),
  downloadSelectedPrints: (payload) =>
	ipcRenderer.invoke("download:selectedPrints", payload),

  onDownloadProgress: (callback) => {
	ipcRenderer.on("download:progress", (_event, data) => callback(data));
  },

  removeDownloadProgressListener: () => {
	ipcRenderer.removeAllListeners("download:progress");
  }
});