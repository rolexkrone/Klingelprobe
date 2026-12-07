// Gemeinsame Hilfen für die Server-Funktionen: Zugangscode, Prüfung der Eingaben, Aufruf der Claude-API.

export const GRENZEN = {
  maxNachrichten: 40,     // Verkäufer + Kunde zusammen pro Gespräch
  maxZeichen: 1200,       // pro Nachricht des Verkäufers
  maxTokensGespraech: 300,
  maxTokensAuswertung: 3000,
};

export const STANDARD_MODELLE = {
  gespraech: "claude-haiku-5-5",
  auswertung: "claude-sonnet-5-5",
};

export function json(daten, status = 200) {
  return new Response(JSON.stringify(daten), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

export function fehler(text, status = 400) {
  return json({ fehler: text }, status);
}

// Gibt eine Fehlerantwort zurück, wenn der Zugang nicht passt, sonst null.
export function zugangPruefen(request, env) {
  if (!env.ANTHROPIC_API_KEY) return fehler("Server ist noch nicht eingerichtet: ANTHROPIC_API_KEY fehlt.", 500);
  if (!env.ACCESS_CODE) return fehler("Server ist noch nicht eingerichtet: ACCESS_CODE fehlt.", 500);
  const code = request.headers.get("x-access-code") || "";
  if (!gleich(code, env.ACCESS_CODE)) return fehler("Zugangscode stimmt nicht.", 401);
  return null;
}

// Vergleich ohne frühen Abbruch, damit der Code nicht über die Antwortzeit erraten werden kann.
function gleich(a, b) {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let unterschied = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) unterschied |= (x[i] || 0) ^ (y[i] || 0);
  return unterschied === 0;
}

// Prüft den Gesprächsverlauf aus dem Browser.
// Erwartet: [{rolle:"kunde", text}, {rolle:"verkaeufer", text}, ...], beginnt mit der Eröffnung des Kunden.
export function verlaufPruefen(verlauf) {
  if (!Array.isArray(verlauf) || verlauf.length === 0) return "Gesprächsverlauf fehlt.";
  if (verlauf.length > GRENZEN.maxNachrichten) return "Das Gespräch ist zu lang. Bitte beenden und auswerten.";
  for (let i = 0; i < verlauf.length; i++) {
    const n = verlauf[i];
    const erwartet = i % 2 === 0 ? "kunde" : "verkaeufer";
    if (!n || n.rolle !== erwartet || typeof n.text !== "string") return "Gesprächsverlauf ist ungültig.";
    if (n.text.trim() === "") return "Eine Nachricht ist leer.";
    if (n.text.length > GRENZEN.maxZeichen) return `Eine Nachricht ist zu lang (höchstens ${GRENZEN.maxZeichen} Zeichen).`;
  }
  return null;
}

// Wandelt den Verlauf in Nachrichten für die Claude-API um.
// Der Verkäufer ist "user", der Kunde ist "assistant". Die API beginnt mit einer user-Nachricht,
// darum steht vorne das Klingeln.
export function alsNachrichten(verlauf) {
  const nachrichten = [{ role: "user", content: "(Es klingelt. Du öffnest die Tür.)" }];
  for (const n of verlauf) {
    nachrichten.push({ role: n.rolle === "verkaeufer" ? "user" : "assistant", content: n.text });
  }
  return nachrichten;
}

export function alsMitschrift(verlauf, kundenName) {
  return verlauf
    .map((n) => (n.rolle === "verkaeufer" ? "Verkäufer: " : kundenName + ": ") + n.text)
    .join("\n");
}

async function claudeAufruf(env, body) {
  const antwort = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const daten = await antwort.json().catch(() => ({}));
  if (!antwort.ok) {
    const grund = daten?.error?.message || `Status ${antwort.status}`;
    throw new Error("Claude-API: " + grund);
  }
  return daten;
}

function nurText(daten) {
  return (daten.content || [])
    .filter((teil) => teil.type === "text")
    .map((teil) => teil.text)
    .join("")
    .trim();
}

export async function claude(env, { model, system, messages, max_tokens }) {
  return nurText(await claudeAufruf(env, { model, system, messages, max_tokens }));
}

// Lässt Claude ein Werkzeug aufrufen und gibt dessen Eingabe als fertiges Objekt zurück.
// So prüft die API das Format, statt dass wir JSON aus freiem Text herauslesen müssen.
export async function claudeWerkzeug(env, { model, system, messages, max_tokens, werkzeug }) {
  const daten = await claudeAufruf(env, {
    model, system, messages, max_tokens,
    tools: [werkzeug],
    tool_choice: { type: "tool", name: werkzeug.name },
  });
  const aufruf = (daten.content || []).find((teil) => teil.type === "tool_use" && teil.name === werkzeug.name);
  if (aufruf && aufruf.input && typeof aufruf.input === "object") return aufruf.input;
  // Notfall: Antwort kam doch als Text.
  const text = nurText(daten);
  console.log("Auswertung ohne Werkzeugaufruf, stop_reason:", daten.stop_reason, "Text:", text.slice(0, 500));
  return jsonAusText(text);
}

// Holt das JSON-Objekt aus der Antwort der Auswertung, auch wenn Text drumherum steht.
export function jsonAusText(text) {
  const start = text.indexOf("{");
  const ende = text.lastIndexOf("}");
  if (start === -1 || ende <= start) throw new Error("Auswertung hatte kein JSON.");
  return JSON.parse(text.slice(start, ende + 1));
}

export function antwortAufbereiten(text) {
  let ende = null;
  if (/\[TERMIN\]/i.test(text)) ende = "termin";
  else if (/\[ENDE\]/i.test(text)) ende = "tuer_zu";
  const sauber = text.replace(/\[(TERMIN|ENDE)\]/gi, "").trim() || "(schweigt)";
  return { text: sauber, ende };
}

export function auswertungPruefen(a) {
  const zahl = (wert, max) => Math.max(0, Math.min(max, Math.round(Number(wert) || 0)));
  const phasen = Array.isArray(a.phasen) ? a.phasen.slice(0, 6) : [];
  return {
    punkte: zahl(a.punkte, 100),
    ergebnis: String(a.ergebnis || "offen"),
    phasen: phasen.map((p) => ({ name: String(p.name || ""), punkte: zahl(p.punkte, 5), kommentar: String(p.kommentar || "") })),
    gut: String(a.gut || ""),
    verlorenAn: String(a.verlorenAn || ""),
    besser: (Array.isArray(a.besser) ? a.besser : []).slice(0, 3).map(String),
  };
}
