import { useEffect, useMemo, useState } from "react";
import { parseDecklist } from "./lib/parseDecklist";
import "./App.css";

const REQUEST_DELAY_MS = 650;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getPreviewImage(card) {
  if (card?.image_uris?.normal) return card.image_uris.normal;
  if (card?.image_uris?.large) return card.image_uris.large;

  if (card?.card_faces?.[0]?.image_uris?.normal) {
	return card.card_faces[0].image_uris.normal;
  }

  if (card?.card_faces?.[0]?.image_uris?.large) {
	return card.card_faces[0].image_uris.large;
  }

  return null;
}

function getStatusClass(status) {
  if (status === "Loaded") return "status loaded";
  if (status === "Selected") return "status selected";
  if (status === "Loading") return "status loading";
  if (status === "Error") return "status error";

  return "status queued";
}

function getUsdPrice(print) {
  const rawPrice = print?.prices?.usd || print?.prices?.usd_foil;
  const price = Number(rawPrice);

  if (Number.isNaN(price)) return null;

  return price;
}

function choosePrintByRule(card, rule, preferredSetCode) {
  if (!card?.prints?.length) return null;

  const prints = [...card.prints];

  if (rule === "newest") {
	return prints[0];
  }

  if (rule === "oldest") {
	return prints[prints.length - 1];
  }

  if (rule === "cheapest") {
	const pricedPrints = prints
  	.map((print) => ({
    	print,
    	price: getUsdPrice(print)
  	}))
  	.filter((item) => item.price !== null)
  	.sort((a, b) => a.price - b.price);

	return pricedPrints[0]?.print || prints[0];
  }

  if (rule === "set") {
	const setCode = preferredSetCode.trim().toLowerCase();

	if (!setCode) return prints[0];

	return prints.find((print) => print.set?.toLowerCase() === setCode) || prints[0];
  }

  return prints[0];
}

export default function App() {
  const [rawText, setRawText] = useState(
	"1 Sol Ring\n1 Lightning Bolt\n1 Counterspell\n1 Atraxa, Praetors' Voice"
  );

  const [cards, setCards] = useState([]);
  const [activeCardId, setActiveCardId] = useState(null);
  const [selectedPrints, setSelectedPrints] = useState({});
  const [quality, setQuality] = useState("png");
  const [downloadCopies, setDownloadCopies] = useState(false);
  const [filter, setFilter] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [activityLog, setActivityLog] = useState([]);
  const [autoSelectRule, setAutoSelectRule] = useState("newest");
  const [preferredSetCode, setPreferredSetCode] = useState("");
  const [downloadProgress, setDownloadProgress] = useState({
	completedFiles: 0,
	totalFiles: 0,
	currentCardName: "",
	currentFileName: "",
	active: false
  });

  const activeCard = cards.find((card) => card.id === activeCardId) || null;

  const filteredCards = useMemo(() => {
	const term = filter.trim().toLowerCase();

	if (!term) return cards;

	return cards.filter((card) => card.name.toLowerCase().includes(term));
  }, [cards, filter]);

  const selectedCount = cards.filter((card) => selectedPrints[card.id]).length;

  const progressPercent =
	downloadProgress.totalFiles > 0
  	? Math.round((downloadProgress.completedFiles / downloadProgress.totalFiles) * 100)
  	: 0;

  useEffect(() => {
	window.mtgApp.onDownloadProgress((progress) => {
  	setDownloadProgress((previous) => ({
    	...previous,
    	...progress,
    	active: true
  	}));
	});

	return () => {
  	window.mtgApp.removeDownloadProgressListener();
	};
  }, []);

  function addLog(message) {
	const timestamp = new Date().toLocaleTimeString();

	setActivityLog((previous) =>
  	[`${timestamp} - ${message}`, ...previous].slice(0, 25)
	);
  }

  async function handleFileUpload(event) {
	const file = event.target.files?.[0];

	if (!file) return;

	const text = await file.text();

	setRawText(text);
	addLog(`Loaded file: ${file.name}`);
  }

  async function loadPrintOptions() {
	const parsedCards = parseDecklist(rawText);

	if (!parsedCards.length) {
  	alert("No valid card names were found.");
  	return;
	}

	setCards(parsedCards);
	setSelectedPrints({});
	setActiveCardId(null);
	setIsLoading(true);
	setDownloadProgress({
  	completedFiles: 0,
  	totalFiles: 0,
  	currentCardName: "",
  	currentFileName: "",
  	active: false
	});

	addLog(`Parsed ${parsedCards.length} unique card name(s).`);

	const updatedCards = [...parsedCards];

	for (let i = 0; i < updatedCards.length; i++) {
  	updatedCards[i] = {
    	...updatedCards[i],
    	status: "Loading",
    	error: null
  	};

  	setCards([...updatedCards]);

  	try {
    	const prints = await window.mtgApp.searchPrints(updatedCards[i].name);

    	updatedCards[i] = {
      	...updatedCards[i],
      	status: prints.length ? "Loaded" : "Error",
      	prints,
      	error: prints.length ? null : "No prints found"
    	};

    	addLog(`${updatedCards[i].name}: found ${prints.length} print option(s).`);
  	} catch (error) {
    	updatedCards[i] = {
      	...updatedCards[i],
      	status: "Error",
      	prints: [],
      	error: error.message
    	};

    	addLog(`${updatedCards[i].name}: ${error.message}`);
  	}

  	setCards([...updatedCards]);

  	await sleep(REQUEST_DELAY_MS);
	}

	setIsLoading(false);
	addLog("Finished loading Scryfall print options.");
  }

  function choosePrint(cardId, print) {
	setSelectedPrints((previous) => ({
  	...previous,
  	[cardId]: print
	}));

	setCards((previous) =>
  	previous.map((card) =>
    	card.id === cardId
      	? {
          	...card,
          	status: "Selected"
        	}
      	: card
  	)
	);

	addLog(
  	`Selected ${print.name} - ${print.set_name} #${print.collector_number}.`
	);
  }

  function clearSelectedPrint(cardId) {
	setSelectedPrints((previous) => {
  	const updated = { ...previous };
  	delete updated[cardId];
  	return updated;
	});

	setCards((previous) =>
  	previous.map((card) =>
    	card.id === cardId
      	? {
          	...card,
          	status: card.prints.length ? "Loaded" : card.status
        	}
      	: card
  	)
	);

	addLog("Cleared selected print.");
  }

  function clearAllSelections() {
	setSelectedPrints({});

	setCards((previous) =>
  	previous.map((card) =>
    	card.status === "Selected"
      	? {
          	...card,
          	status: card.prints.length ? "Loaded" : card.status
        	}
      	: card
  	)
	);

	addLog("Cleared all selected prints.");
  }

  function autoSelectPrints() {
	if (!cards.length) {
  	alert("Load Scryfall prints first.");
  	return;
	}

	const newSelections = {};
	let selected = 0;

	const updatedCards = cards.map((card) => {
  	const chosenPrint = choosePrintByRule(card, autoSelectRule, preferredSetCode);

  	if (!chosenPrint) return card;

  	newSelections[card.id] = chosenPrint;
  	selected++;

  	return {
    	...card,
    	status: "Selected"
  	};
	});

	setSelectedPrints(newSelections);
	setCards(updatedCards);

	addLog(`Auto-selected ${selected} print(s) using rule: ${autoSelectRule}.`);
  }

  async function finishProject() {
	const selectedItems = cards
  	.filter((card) => selectedPrints[card.id])
  	.map((card) => ({
    	cardName: card.name,
    	quantity: card.quantity,
    	selectedPrint: selectedPrints[card.id]
  	}));

	if (!selectedItems.length) {
  	alert("No print selections found. Select at least one print first.");
  	return;
	}

	const unselectedCount = cards.length - selectedItems.length;

	const confirmed = window.confirm(
  	`Download ${selectedItems.length} selected print(s)?` +
    	(unselectedCount
      	? `\n\n${unselectedCount} card(s) do not have a selected print and will be skipped.`
      	: "")
	);

	if (!confirmed) return;

	const outputFolder = await window.mtgApp.chooseFolder();

	if (!outputFolder) {
  	addLog("Download cancelled. No output folder selected.");
  	return;
	}

	try {
  	setDownloadProgress({
    	completedFiles: 0,
    	totalFiles: 0,
    	currentCardName: "",
    	currentFileName: "",
    	active: true
  	});

  	addLog("Starting download...");

  	const result = await window.mtgApp.downloadSelectedPrints({
    	outputFolder,
    	selectedItems,
    	quality,
    	downloadCopies
  	});

  	setDownloadProgress((previous) => ({
    	...previous,
    	active: false
  	}));

  	addLog(`Saved ${result.savedCount} image file(s).`);

  	if (result.errors?.length) {
    	addLog(`${result.errors.length} download error(s) occurred.`);

    	alert(
      	`Finished with errors.\n\nSaved: ${result.savedCount}\nErrors: ${result.errors.length}\n\nCheck the activity log.`
    	);
  	} else {
    	alert(`Done. Saved ${result.savedCount} image file(s).`);
  	}
	} catch (error) {
  	setDownloadProgress((previous) => ({
    	...previous,
    	active: false
  	}));

  	addLog(`Download failed: ${error.message}`);
  	alert(`Download failed: ${error.message}`);
	}
  }

  return (
	<div className="app-shell">
  	<header className="hero">
    	<div>
      	<div className="eyebrow">Scryfall Print Picker</div>
      	<h1>MTG Card Art Downloader</h1>
      	<p>
        	Upload a card list, choose the exact print or artwork for each card,
        	then download the selected card images to a folder.
      	</p>
    	</div>

    	<button
      	className="finish-button"
      	onClick={finishProject}
      	disabled={!selectedCount}
    	>
      	Finish
    	</button>
  	</header>

  	<main className="layout">
    	<section className="panel left-panel">
      	<div className="panel-header">
        	<h2>1. Upload Card List</h2>
        	<span>{cards.length} cards</span>
      	</div>

      	<input
        	className="file-input"
        	type="file"
        	accept=".txt,.csv,.dek,.dec,.list"
        	onChange={handleFileUpload}
      	/>

      	<textarea
        	className="deck-input"
        	value={rawText}
        	onChange={(event) => setRawText(event.target.value)}
        	placeholder={"1 Sol Ring\n1 Lightning Bolt\n1 Counterspell"}
      	/>

      	<div className="options-grid">
        	<label>
          	Image Quality
          	<select
            	value={quality}
            	onChange={(event) => setQuality(event.target.value)}
          	>
            	<option value="png">PNG</option>
            	<option value="large">Large JPG</option>
            	<option value="normal">Normal JPG</option>
          	</select>
        	</label>

        	<label>
          	Auto-select Rule
          	<select
            	value={autoSelectRule}
            	onChange={(event) => setAutoSelectRule(event.target.value)}
          	>
            	<option value="newest">Newest print</option>
            	<option value="oldest">Oldest print</option>
            	<option value="cheapest">Cheapest USD print</option>
            	<option value="set">Preferred set code</option>
          	</select>
        	</label>

        	{autoSelectRule === "set" && (
          	<label>
            	Preferred Set Code
            	<input
              	className="small-input"
              	value={preferredSetCode}
              	onChange={(event) => setPreferredSetCode(event.target.value)}
              	placeholder="Example: cmm, slx, mh3"
            	/>
          	</label>
        	)}

        	<label className="checkbox-option">
          	<input
            	type="checkbox"
            	checked={downloadCopies}
            	onChange={(event) => setDownloadCopies(event.target.checked)}
          	/>
          	Download copies based on quantities
        	</label>
      	</div>

      	<button
        	className="primary-button"
        	onClick={loadPrintOptions}
        	disabled={isLoading || !rawText.trim()}
      	>
        	{isLoading ? "Loading print options..." : "Load Scryfall Prints"}
      	</button>

      	<div className="button-row">
        	<button
          	className="secondary-button"
          	onClick={autoSelectPrints}
          	disabled={!cards.length || isLoading}
        	>
          	Auto-select
        	</button>

        	<button
          	className="danger-button"
          	onClick={clearAllSelections}
          	disabled={!selectedCount}
        	>
          	Clear All
        	</button>
      	</div>

      	<input
        	className="filter-input"
        	value={filter}
        	onChange={(event) => setFilter(event.target.value)}
        	placeholder="Filter cards..."
      	/>

      	<div className="card-list">
        	{filteredCards.map((card) => {
          	const hasSelection = Boolean(selectedPrints[card.id]);

          	return (
            	<button
              	key={card.id}
              	className={
                	activeCardId === card.id
                  	? "card-list-item active"
                  	: hasSelection
                    	? "card-list-item selected-card"
                    	: "card-list-item"
              	}
              	onClick={() => setActiveCardId(card.id)}
            	>
              	<div>
                	<strong>{card.name}</strong>

                	<small>
                  	Qty: {card.quantity} | Prints: {card.prints.length}
                	</small>

                	{hasSelection && (
                  	<small className="selected-text">
                    	Selected: {selectedPrints[card.id].set_name} #
                    	{selectedPrints[card.id].collector_number}
                  	</small>
                	)}

                	{card.error && (
                  	<small className="error-text">{card.error}</small>
                	)}
              	</div>

              	<span className={getStatusClass(card.status)}>
                	{card.status}
              	</span>
            	</button>
          	);
        	})}
      	</div>
    	</section>

    	<section className="panel print-panel">
      	<div className="panel-header">
        	<div>
          	<h2>2. Choose a Print</h2>
          	<p>Click a card on the left, then choose the print you want.</p>
        	</div>

        	<span>{selectedCount} selected</span>
      	</div>

      	{downloadProgress.active && (
        	<div className="progress-card">
          	<div className="progress-header">
            	<strong>Downloading...</strong>
            	<span>{progressPercent}%</span>
          	</div>

          	<div className="progress-bar">
            	<div
              	className="progress-fill"
              	style={{ width: `${progressPercent}%` }}
            	/>
          	</div>

          	<small>
            	{downloadProgress.completedFiles} / {downloadProgress.totalFiles} file(s)
          	</small>

          	{downloadProgress.currentCardName && (
            	<small>
              	Current: {downloadProgress.currentCardName}
            	</small>
          	)}

          	{downloadProgress.currentFileName && (
            	<small className="filename-text">
              	{downloadProgress.currentFileName}
            	</small>
          	)}
        	</div>
      	)}

      	{!activeCard && (
        	<div className="empty-state">
          	<h3>No card selected</h3>
          	<p>Load a card list and select a card to view print options.</p>
        	</div>
      	)}

      	{activeCard && (
        	<>
          	<div className="active-card-summary">
            	<div>
              	<strong>{activeCard.name}</strong>
              	<span>{activeCard.prints.length} print option(s)</span>
            	</div>

            	{selectedPrints[activeCard.id] && (
              	<button
                	className="danger-button compact"
                	onClick={() => clearSelectedPrint(activeCard.id)}
              	>
                	Clear Selected Print
              	</button>
            	)}
          	</div>

          	<div className="print-grid">
            	{activeCard.prints.map((print) => {
              	const previewImage = getPreviewImage(print);
              	const isSelected = selectedPrints[activeCard.id]?.id === print.id;
              	const usdPrice = getUsdPrice(print);

              	return (
                	<article
                  	key={print.id}
                  	className={isSelected ? "print-card chosen" : "print-card"}
                	>
                  	{isSelected && <div className="chosen-badge">Chosen</div>}

                  	<div className="image-frame">
                    	{previewImage ? (
                      	<img src={previewImage} alt={print.name} />
                    	) : (
                      	<div className="no-image">No image available</div>
                    	)}
                  	</div>

                  	<div className="print-info">
                    	<strong>{print.set_name}</strong>

                    	<span>
                      	{print.set?.toUpperCase()} #{print.collector_number}
                    	</span>

                    	<span>{print.released_at || "Unknown release date"}</span>

                    	<span>Artist: {print.artist || "Unknown"}</span>

                    	{usdPrice !== null && <span>USD: ${usdPrice.toFixed(2)}</span>}
                  	</div>

                  	<div className="print-actions">
                    	<a
                      	href={print.scryfall_uri}
                      	target="_blank"
                      	rel="noreferrer"
                    	>
                      	Open
                    	</a>

                    	<button onClick={() => choosePrint(activeCard.id, print)}>
                      	{isSelected ? "Chosen" : "Choose"}
                    	</button>
                  	</div>
                	</article>
              	);
            	})}
          	</div>
        	</>
      	)}
    	</section>
  	</main>

  	<section className="activity-panel">
    	<div className="panel-header">
      	<h2>Activity Log</h2>
      	<button onClick={() => setActivityLog([])}>Clear</button>
    	</div>

    	<div className="log-box">
      	{activityLog.length ? (
        	activityLog.map((entry, index) => <div key={index}>{entry}</div>)
      	) : (
        	<div className="muted">No activity yet.</div>
      	)}
    	</div>
  	</section>
	</div>
  );
}