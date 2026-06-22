export function parseDecklist(text) {  const cardMap = new Map();
  String(text || "")    .split(/\r?\n/)    .map((line) => line.trim())    .filter(Boolean)    .forEach((line) => {      if (/^(#|\/\/|--)/.test(line)) return;      if (/^(sideboard|commander|companion|maybeboard)$/i.test(line)) return;
      let quantity = 1;      let working = line.replace(/^SB:\s*/i, "").trim();
      const quantityMatch = working.match(/^(\d+)x?\s+(.+)$/i);
      if (quantityMatch) {        quantity = Number(quantityMatch[1]);        working = quantityMatch[2].trim();      }
      working = working        .replace(/\s+\F\$/i, "")        .replace(/\s+\[[A-Z0-9]{2,6}\]$/i, "")        .replace(/\s+\([A-Z0-9]{2,6}\)\s*\d+[a-z]?$/i, "")        .replace(/\s+\d+[a-z]?$/i, "")        .trim();
      if (!working) return;
      const key = working.toLowerCase();
      if (cardMap.has(key)) {        const existing = cardMap.get(key);        cardMap.set(key, {          ...existing,          quantity: existing.quantity + quantity        });      } else {        cardMap.set(key, {          id: crypto.randomUUID(),          name: working,          quantity,          status: "Queued",          prints: [],          error: null        });      }    });
  return Array.from(cardMap.values());}