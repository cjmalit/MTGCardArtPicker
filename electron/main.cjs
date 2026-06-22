const { app, BrowserWindow, ipcMain, dialog } = require("electron");
const path = require("path");
const fs = require("fs/promises");

const isDev = !app.isPackaged;

const APP_USER_AGENT = "MTGScryfallArtPicker/1.0";
const SCRYFALL_SEARCH_URL = "https://api.scryfall.com/cards/search";
const REQUEST_DELAY_MS = 600;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sanitizeFileName(value) {
  return String(value || "card")
	.replace(/[\\/:*?"<>|]/g, "-")
	.replace(/\s+/g, " ")
	.trim()
	.slice(0, 160);
}

function getImageTargets(card, quality) {
  const requestedQuality = quality || "png";

  if (card?.image_uris?.[requestedQuality]) {
	return [
  	{
    	url: card.image_uris[requestedQuality],
    	suffix: ""
  	}
	];
  }

  if (card?.image_uris?.large) {
	return [
  	{
    	url: card.image_uris.large,
    	suffix: ""
  	}
	];
  }

  if (Array.isArray(card?.card_faces)) {
	return card.card_faces
  	.map((face, index) => {
    	const url =
      	face?.image_uris?.[requestedQuality] ||
      	face?.image_uris?.large ||
      	face?.image_uris?.normal;

    	if (!url) return null;

    	return {
      	url,
      	suffix: `-${index + 1}-${sanitizeFileName(face.name || "face")}`
    	};
  	})
  	.filter(Boolean);
  }

  return [];
}

async function fetchJson(url) {
  const response = await fetch(url, {
	headers: {
  	"User-Agent": APP_USER_AGENT,
  	Accept: "application/json"
	}
  });

  if (!response.ok) {
	let message = `HTTP ${response.status}`;

	try {
  	const body = await response.json();

  	if (body?.details) {
    	message = body.details;
  	}
	} catch {
  	// Ignore JSON parse error.
	}

	throw new Error(message);
  }

  return response.json();
}

async function searchScryfallPrints(cardName) {
  const prints = [];

  let url =
	`${SCRYFALL_SEARCH_URL}?q=` +
	encodeURIComponent(`!"${cardName}"`) +
	"&unique=prints&order=released&dir=desc";

  while (url) {
	const data = await fetchJson(url);

	if (Array.isArray(data.data)) {
  	prints.push(...data.data);
	}

	url = data.has_more ? data.next_page : null;

	if (url) {
  	await sleep(REQUEST_DELAY_MS);
	}
  }

  return prints;
}

async function downloadImage(url, outputPath) {
  const response = await fetch(url, {
	headers: {
  	"User-Agent": APP_USER_AGENT,
  	Accept: "*/*"
	}
  });

  if (!response.ok) {
	throw new Error(`Failed to download image: HTTP ${response.status}`);
  }

  const arrayBuffer = await response.arrayBuffer();
  await fs.writeFile(outputPath, Buffer.from(arrayBuffer));
}

function createWindow() {
  const win = new BrowserWindow({
	width: 1450,
	height: 950,
	minWidth: 1100,
	minHeight: 700,
	title: "MTG Scryfall Art Picker",
	webPreferences: {
  	preload: path.join(__dirname, "preload.cjs"),
  	contextIsolation: true,
  	nodeIntegration: false
	}
  });

  if (isDev) {
	win.loadURL("http://localhost:5173");
  } else {
	win.loadFile(path.join(__dirname, "../dist/index.html"));
  }
}

app.whenReady().then(() => {
  createWindow();

  app.on("activate", () => {
	if (BrowserWindow.getAllWindows().length === 0) {
  	createWindow();
	}
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
	app.quit();
  }
});

ipcMain.handle("scryfall:searchPrints", async (_event, cardName) => {
  return searchScryfallPrints(cardName);
});

ipcMain.handle("dialog:chooseFolder", async () => {
  const result = await dialog.showOpenDialog({
	title: "Choose folder to save selected MTG card prints",
	properties: ["openDirectory", "createDirectory"]
  });

  if (result.canceled || !result.filePaths?.length) {
	return null;
  }

  return result.filePaths[0];
});

ipcMain.handle("download:selectedPrints", async (event, payload) => {
  const {
	outputFolder,
	selectedItems,
	quality = "png",
	downloadCopies = false
  } = payload;

  if (!outputFolder) {
	throw new Error("Output folder was not provided.");
  }

  if (!Array.isArray(selectedItems) || selectedItems.length === 0) {
	throw new Error("No selected prints were provided.");
  }

  let savedCount = 0;
  const errors = [];

  let totalFiles = 0;

  for (const item of selectedItems) {
	const { quantity, selectedPrint } = item;
	const imageTargets = getImageTargets(selectedPrint, quality);
	const copies = downloadCopies ? Math.max(1, Number(quantity || 1)) : 1;
	totalFiles += imageTargets.length * copies;
  }

  let completedFiles = 0;

  function sendProgress(currentCardName, currentFileName) {
	event.sender.send("download:progress", {
  	completedFiles,
  	totalFiles,
  	currentCardName,
  	currentFileName
	});
  }

  sendProgress("", "");

  for (const item of selectedItems) {
	const { cardName, quantity, selectedPrint } = item;

	const imageTargets = getImageTargets(selectedPrint, quality);

	if (!imageTargets.length) {
  	errors.push(`${cardName}: no downloadable image found`);
  	continue;
	}

	const copies = downloadCopies ? Math.max(1, Number(quantity || 1)) : 1;

	for (let copy = 1; copy <= copies; copy++) {
  	for (const target of imageTargets) {
    	const extension = quality === "png" ? "png" : "jpg";
    	const copySuffix = copies > 1 ? `-copy-${copy}` : "";

    	const filename =
      	`${sanitizeFileName(cardName)}` +
      	`-${sanitizeFileName(selectedPrint.set || "set")}` +
      	`-${sanitizeFileName(selectedPrint.collector_number || "no")}` +
      	`${target.suffix}` +
      	`${copySuffix}` +
      	`.${extension}`;

    	const outputPath = path.join(outputFolder, filename);

    	try {
      	sendProgress(cardName, filename);

      	await downloadImage(target.url, outputPath);

      	savedCount++;
      	completedFiles++;

      	sendProgress(cardName, filename);
    	} catch (error) {
      	errors.push(`${cardName}: ${error.message}`);
    	}

    	await sleep(100);
  	}
	}
  }

  return {
	savedCount,
	errors
  };
});