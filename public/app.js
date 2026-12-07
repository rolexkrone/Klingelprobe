// Klingelprobe – Oberfläche im Browser.
// Ablauf: Zugangscode → Kunde wählen → Gespräch (Sprache oder Text) → Auswertung.

const $ = (id) => document.getElementById(id);

const zustand = {
  code: lesen("kp-code") || "",
  personas: [],
  typen: [],
  blind: false,       // Zufallskunde: Typ wird erst in der Auswertung verraten
  persona: null,
  stufe: "mittel",
  verlauf: [],        // [{rolle:"kunde"|"verkaeufer", text}]
  ende: null,         // null | "termin" | "tuer_zu"
  wartet: false,
  ton: lesen("kp-ton") !== "aus",
};

// ---------- Speicher (kann im privaten Modus fehlen) ----------
function lesen(schluessel) { try { return localStorage.getItem(schluessel); } catch { return null; } }
function schreiben(schluessel, wert) { try { localStorage.setItem(schluessel, wert); } catch { /* egal */ } }
function loeschen(schluessel) { try { localStorage.removeItem(schluessel); } catch { /* egal */ } }

// ---------- Seiten ----------
function zeige(seite) {
  for (const id of ["s-zugang", "s-auswahl", "s-gespraech", "s-auswertung"]) $(id).hidden = id !== seite;
  window.scrollTo(0, 0);
}

// ---------- Server ----------
async function api(pfad, daten) {
  const antwort = await fetch(pfad, {
    method: daten ? "POST" : "GET",
    headers: { "content-type": "application/json", "x-access-code": zustand.code },
    body: daten ? JSON.stringify(daten) : undefined,
  });
  const inhalt = await antwort.json().catch(() => ({}));
  if (!antwort.ok) {
    const e = new Error(inhalt.fehler || `Fehler ${antwort.status}`);
    e.status = antwort.status;
    throw e;
  }
  return inhalt;
}

// ---------- Stimme ----------
const Erkennung = window.SpeechRecognition || window.webkitSpeechRecognition;
const kannSprechen = "speechSynthesis" in window;
let erkennung = null;
let hoertZu = false;

let stimmen = [];
function stimmenLaden() { if (kannSprechen) stimmen = speechSynthesis.getVoices(); }
if (kannSprechen) {
  stimmenLaden();
  speechSynthesis.addEventListener?.("voiceschanged", stimmenLaden);
}

function stimmeFinden(art) {
  if (!kannSprechen) return null;
  if (stimmen.length === 0) stimmenLaden();
  const deutsch = stimmen.filter((v) => v.lang && v.lang.replace("_", "-").toLowerCase().startsWith("de"));
  if (deutsch.length === 0) return null;
  // Stimmen auf dem Gerät zuerst: Online-Stimmen fallen auf Handys gern aus.
  const sortiert = [...deutsch].sort((a, b) => Number(b.localService) - Number(a.localService));
  const weiblich = /(female|frau|anna|petra|helena|katja|hedda|marlene|vicki|sabine|amala|seraphina|louisa|elke)/i;
  const maennlich = /(male|mann|markus|yannick|conrad|stefan|hans|killian|florian|bernd|jonas|ralf|viktor)/i;
  const passend = sortiert.find((v) => (art === "female" ? weiblich : maennlich).test(v.name) && !(art === "female" ? /\bmale\b/i : /female/i).test(v.name));
  return passend || sortiert[0];
}

// Bricht laufende Sprachausgabe ab, aber nur wenn wirklich etwas läuft:
// Chrome auf Android verschluckt sonst den nächsten Satz direkt nach cancel().
function leise() {
  if (kannSprechen && (speechSynthesis.speaking || speechSynthesis.pending)) speechSynthesis.cancel();
}

let aktuellerSatz = null; // Verweis halten, sonst räumt Chrome den Satz vor dem Ende weg
function sprich(text, erzwingen = false) {
  return new Promise((fertig) => {
    if ((!zustand.ton && !erzwingen) || !kannSprechen) return fertig();
    const nurGesprochen = text.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
    if (!nurGesprochen) return fertig();
    const warLaut = speechSynthesis.speaking || speechSynthesis.pending;
    leise();
    const satz = new SpeechSynthesisUtterance(nurGesprochen);
    satz.lang = "de-DE";
    const art = zustand.persona?.stimme || "male";
    const stimme = stimmeFinden(art);
    if (stimme) satz.voice = stimme;
    satz.pitch = art === "female" ? 1.1 : 0.85;
    satz.rate = zustand.persona?.id === "huber" ? 0.92 : 1.0;
    aktuellerSatz = satz;
    let erledigt = false;
    const ende = () => { if (!erledigt) { erledigt = true; clearTimeout(notbremse); fertig(); } };
    // Falls das Gerät kein Ende meldet, nicht ewig warten (ca. 90 ms pro Zeichen, mindestens 3 s).
    const notbremse = setTimeout(ende, Math.max(3000, nurGesprochen.length * 90));
    satz.onend = ende;
    satz.onerror = ende;
    const los = () => { speechSynthesis.resume(); speechSynthesis.speak(satz); };
    if (warLaut) setTimeout(los, 150); else los();
  });
}

function mikroBereit() {
  const knopf = $("mikro");
  if (!Erkennung) {
    knopf.disabled = true;
    knopf.title = "Spracheingabe gibt es in diesem Browser nicht – bitte tippen oder Chrome/Edge nutzen.";
    return;
  }
  erkennung = new Erkennung();
  erkennung.lang = "de-DE";
  erkennung.interimResults = true;
  erkennung.continuous = false;
  let endtext = "";

  erkennung.onstart = () => { hoertZu = true; endtext = ""; knopf.setAttribute("aria-pressed", "true"); knopf.setAttribute("aria-label", "Zuhören beenden"); };
  erkennung.onresult = (ereignis) => {
    let zwischen = "";
    endtext = "";
    for (const ergebnis of ereignis.results) {
      if (ergebnis.isFinal) endtext += ergebnis[0].transcript;
      else zwischen += ergebnis[0].transcript;
    }
    $("text").value = (endtext + zwischen).trim();
  };
  erkennung.onerror = (ereignis) => {
    if (ereignis.error === "not-allowed" || ereignis.error === "service-not-allowed") {
      zeigeFehler("g-fehler", "Bitte erlaube den Zugriff aufs Mikrofon – oder tippe deine Antwort.");
    } else if (ereignis.error !== "no-speech" && ereignis.error !== "aborted") {
      zeigeFehler("g-fehler", "Spracheingabe hat nicht geklappt – versuch's nochmal oder tippe.");
    }
  };
  erkennung.onend = () => {
    hoertZu = false;
    knopf.setAttribute("aria-pressed", "false");
    knopf.setAttribute("aria-label", "Sprechen");
    if ($("text").value.trim() && !zustand.wartet) senden();
  };

  knopf.addEventListener("click", () => {
    if (hoertZu) { erkennung.stop(); return; }
    if (zustand.wartet || zustand.ende) return;
    leise();
    $("text").value = "";
    versteckeFehler("g-fehler");
    try { erkennung.start(); } catch { /* läuft schon */ }
  });
}

// ---------- Anzeige ----------
function zeigeFehler(id, text) { const el = $(id); el.textContent = text; el.hidden = false; }
function versteckeFehler(id) { $(id).hidden = true; }

function blase(liste, rolle, text) {
  const li = document.createElement("li");
  li.className = rolle;
  // Handlungen in Klammern kursiv, Rest als normaler Text – ohne innerHTML, damit nichts eingeschleust wird.
  for (const teil of text.split(/(\([^)]*\))/g)) {
    if (!teil) continue;
    if (/^\(.*\)$/.test(teil)) {
      const em = document.createElement("span");
      em.className = "handlung";
      em.textContent = teil;
      li.append(em);
    } else {
      li.append(document.createTextNode(teil));
    }
  }
  if (rolle === "kunde" && liste.id === "verlauf" && kannSprechen) {
    const knopf = document.createElement("button");
    knopf.type = "button";
    knopf.className = "anhoeren";
    knopf.setAttribute("aria-label", "Nochmal anhören");
    knopf.textContent = "▶ anhören";
    knopf.addEventListener("click", () => sprich(text, true));
    li.append(knopf);
  }
  liste.append(li);
  return li;
}

function systemZeile(text) {
  const li = document.createElement("li");
  li.className = "system";
  li.textContent = text;
  $("verlauf").append(li);
}

function initialen(name) {
  return name.replace(/^(Herr|Frau)\s+/, "").slice(0, 1).toUpperCase();
}

function warten(an, text = "überlegt …") {
  zustand.wartet = an;
  $("tippt").hidden = !an;
  $("tippt-text").textContent = text;
  $("senden").disabled = an || !!zustand.ende;
  $("text").disabled = an || !!zustand.ende;
  if (Erkennung) $("mikro").disabled = an || !!zustand.ende;
}

// ---------- Zugang ----------
async function anmelden(code) {
  zustand.code = code;
  const { personas, typen } = await api("/api/personas");
  zustand.personas = personas;
  zustand.typen = typen || [];
  schreiben("kp-code", code);
  auswahlAufbauen();
  zeige("s-auswahl");
}

$("f-zugang").addEventListener("submit", async (e) => {
  e.preventDefault();
  versteckeFehler("zugang-fehler");
  const knopf = e.submitter || e.target.querySelector("button");
  knopf.disabled = true;
  try {
    await anmelden($("code").value.trim());
  } catch (fehler) {
    zeigeFehler("zugang-fehler", fehler.message);
  } finally {
    knopf.disabled = false;
  }
});

// ---------- Auswahl ----------
function personaKarte(p) {
  const k = document.createElement("button");
  k.type = "button";
  k.className = "persona";
  const titel = document.createElement("strong"); titel.textContent = `${p.name}, ${p.alter}`;
  const tag = document.createElement("span"); tag.className = "tag"; tag.textContent = p.kurz;
  const text = document.createElement("p"); text.textContent = p.beschreibung;
  const los = document.createElement("span"); los.className = "los"; los.textContent = "Klingeln →";
  k.append(titel, tag, text, los);
  k.addEventListener("click", () => gespraechStarten(p, false));
  return k;
}

function gruppe(titelText, untertitel, typId, personas) {
  const box = document.createElement("section");
  box.className = "gruppe";
  const kopf = document.createElement("div"); kopf.className = "gruppe-kopf";
  const h = document.createElement("h2");
  if (typId) { const punkt = document.createElement("span"); punkt.className = `typpunkt typ-${typId}`; punkt.setAttribute("aria-hidden", "true"); h.append(punkt); }
  h.append(document.createTextNode(titelText));
  const u = document.createElement("p"); u.className = "unter"; u.textContent = untertitel;
  kopf.append(h, u);
  const raster = document.createElement("div"); raster.className = "raster";
  for (const p of personas) raster.append(personaKarte(p));
  box.append(kopf, raster);
  return box;
}

function auswahlAufbauen() {
  const ziel = $("personas");
  ziel.replaceChildren();
  for (const t of zustand.typen) {
    const liste = zustand.personas.filter((p) => p.typ === t.id);
    if (liste.length) ziel.append(gruppe(`Typ ${t.name}`, t.profil, t.id, liste));
  }
  const klassiker = zustand.personas.filter((p) => !p.typ);
  if (klassiker.length) ziel.append(gruppe("Einwand-Klassiker", "Typische Einwände aus der Praxis: zu alt, Heizungsgesetz, schon drei Angebote.", null, klassiker));
  $("sprach-hinweis").textContent = Erkennung
    ? "Tipp: Tippe aufs Mikrofon, sprich deinen Satz – er wird automatisch gesendet. Tippen geht immer auch."
    : "Spracheingabe gibt es in diesem Browser nicht (z. B. Safari/iPhone). Du kannst tippen und hörst die Antworten trotzdem. Zum Sprechen: Chrome oder Edge.";
}

$("zufall").addEventListener("click", () => {
  const mitTyp = zustand.personas.filter((p) => p.typ);
  if (mitTyp.length === 0) return;
  gespraechStarten(mitTyp[Math.floor(Math.random() * mitTyp.length)], true);
});

function typVon(persona) { return zustand.typen.find((t) => t.id === persona.typ) || null; }

document.querySelectorAll('input[name="stufe"]').forEach((r) => r.addEventListener("change", () => { zustand.stufe = r.value; }));

$("zur-auswahl").addEventListener("click", (e) => {
  e.preventDefault();
  if (!zustand.code || zustand.personas.length === 0) return;
  stopAlles();
  zeige("s-auswahl");
});

// ---------- Gespräch ----------
function stopAlles() {
  leise();
  if (erkennung && hoertZu) erkennung.abort();
}

async function gespraechStarten(persona, blind = false) {
  stopAlles();
  zustand.persona = persona;
  zustand.blind = blind && Boolean(persona.typ);
  zustand.verlauf = [{ rolle: "kunde", text: persona.eroeffnung }];
  zustand.ende = null;
  $("verlauf").replaceChildren();
  $("g-name").textContent = `${persona.name}, ${persona.alter}`;
  const stufe = { leicht: "Leicht", mittel: "Mittel", schwer: "Schwer" }[zustand.stufe];
  const typ = typVon(persona);
  $("g-kurz").textContent = zustand.blind
    ? `Typ unbekannt – erkenne ihn · ${stufe}`
    : [typ ? `Typ ${typ.name}` : null, persona.kurz, stufe].filter(Boolean).join(" · ");
  $("g-avatar").textContent = initialen(persona.name);
  $("g-avatar").className = "avatar" + (typ && !zustand.blind ? ` typ-${typ.id}` : "");
  versteckeFehler("g-fehler");
  $("text").value = "";
  zeige("s-gespraech");
  systemZeile("Du klingelst. Die Tür geht auf …");
  blase($("verlauf"), "kunde", persona.eroeffnung);
  warten(false);
  await sprich(persona.eroeffnung);
}

async function senden() {
  const text = $("text").value.trim();
  if (!text || zustand.wartet || zustand.ende) return;
  versteckeFehler("g-fehler");
  leise();

  zustand.verlauf.push({ rolle: "verkaeufer", text });
  blase($("verlauf"), "verkaeufer", text);
  $("text").value = "";
  groesseAnpassen();
  warten(true);
  ansEnde();

  try {
    const antwort = await api("/api/chat", { persona: zustand.persona.id, schwierigkeit: zustand.stufe, verlauf: zustand.verlauf });
    zustand.verlauf.push({ rolle: "kunde", text: antwort.text });
    blase($("verlauf"), "kunde", antwort.text);
    zustand.ende = antwort.ende;
    warten(false);
    ansEnde();
    if (antwort.ende === "termin") systemZeile("Termin vereinbart! Gleich kommt die Auswertung.");
    if (antwort.ende === "tuer_zu") systemZeile("Die Tür ist zu. Gleich kommt die Auswertung.");
    await sprich(antwort.text);
    if (antwort.ende) auswerten();
  } catch (fehler) {
    // Die Nachricht des Verkäufers zurücknehmen, damit der Verlauf gültig bleibt.
    zustand.verlauf.pop();
    $("verlauf").lastElementChild?.remove();
    $("text").value = text;
    warten(false);
    if (fehler.status === 401) { loeschen("kp-code"); zeige("s-zugang"); zeigeFehler("zugang-fehler", fehler.message); return; }
    if (/zu lang\. Bitte beenden/.test(fehler.message)) {
      // Gespräch hat die Höchstlänge erreicht: direkt auswerten statt hängen zu bleiben.
      $("text").value = "";
      systemZeile("Das Gespräch ist sehr lang geworden – Zeit für die Auswertung.");
      auswerten();
      return;
    }
    zeigeFehler("g-fehler", fehler.message + " Deine Nachricht steht wieder im Feld.");
  }
}

function ansEnde() { $("f-eingabe").scrollIntoView({ block: "end", behavior: "smooth" }); }

function groesseAnpassen() {
  const feld = $("text");
  feld.style.height = "auto";
  feld.style.height = Math.min(feld.scrollHeight, 160) + "px";
}

$("text").addEventListener("input", groesseAnpassen);
$("text").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); senden(); }
});
$("f-eingabe").addEventListener("submit", (e) => { e.preventDefault(); senden(); });
$("beenden").addEventListener("click", () => {
  if (zustand.wartet) return;
  if (!zustand.verlauf.some((n) => n.rolle === "verkaeufer")) {
    zeigeFehler("g-fehler", "Sag zuerst etwas – dann gibt es eine Auswertung.");
    return;
  }
  auswerten();
});

// ---------- Auswertung ----------
async function auswerten() {
  stopAlles();
  zeige("s-auswertung");
  $("a-laden").hidden = false;
  $("a-inhalt").hidden = true;
  versteckeFehler("a-fehler");
  try {
    const a = await api("/api/evaluate", { persona: zustand.persona.id, verlauf: zustand.verlauf, ende: zustand.ende });
    auswertungZeigen(a);
  } catch (fehler) {
    $("a-laden").hidden = true;
    zeigeFehler("a-fehler", fehler.message);
    const nochmal = document.createElement("button");
    nochmal.className = "knopf haupt";
    nochmal.textContent = "Auswertung nochmal versuchen";
    nochmal.addEventListener("click", () => { nochmal.remove(); auswerten(); });
    $("a-fehler").after(nochmal);
  }
}

function auswertungZeigen(a) {
  $("a-laden").hidden = true;
  $("a-inhalt").hidden = false;
  $("a-punkte").textContent = a.punkte;
  const pille = $("a-ergebnis");
  pille.textContent = a.ergebnis;
  pille.className = "pille" + (/termin/i.test(a.ergebnis) ? " termin" : /tür/i.test(a.ergebnis) ? " tuer" : "");
  $("a-titel").textContent = `Gespräch mit ${zustand.persona.name.replace(/^Herr /, "Herrn ")}`;
  const typ = typVon(zustand.persona);
  $("a-typ").hidden = !typ;
  if (typ) {
    $("a-typ-titel").textContent = zustand.blind ? `Auflösung: Das war Typ ${typ.name}` : `Kundentyp ${typ.name}`;
    $("a-typ-text").textContent = typ.profil;
    $("a-typ-punkt").className = `typpunkt typ-${typ.id}`;
  }

  const phasen = $("a-phasen");
  phasen.replaceChildren();
  for (const p of a.phasen) {
    const li = document.createElement("li");
    const zeile = document.createElement("div"); zeile.className = "zeile";
    const name = document.createElement("span"); name.textContent = p.name;
    const wert = document.createElement("span"); wert.textContent = `${p.punkte}/5`;
    zeile.append(name, wert);
    const balken = document.createElement("div"); balken.className = "balken";
    const fuellung = document.createElement("i"); fuellung.style.width = `${p.punkte * 20}%`;
    balken.append(fuellung);
    balken.setAttribute("role", "img");
    balken.setAttribute("aria-label", `${p.punkte} von 5 Punkten`);
    const kommentar = document.createElement("p"); kommentar.textContent = p.kommentar;
    li.append(zeile, balken, kommentar);
    phasen.append(li);
  }

  $("a-gut").textContent = a.gut;
  $("a-verloren-box").hidden = !a.verlorenAn;
  $("a-verloren").textContent = a.verlorenAn;
  const besser = $("a-besser");
  besser.replaceChildren();
  for (const satz of a.besser) { const li = document.createElement("li"); li.textContent = satz; besser.append(li); }

  const mitschrift = $("a-mitschrift");
  mitschrift.replaceChildren();
  for (const n of zustand.verlauf) blase(mitschrift, n.rolle, n.text);
}

$("nochmal").addEventListener("click", () => gespraechStarten(zustand.persona, false));
$("anderer").addEventListener("click", () => zeige("s-auswahl"));

// ---------- Ton an/aus ----------
function tonAnzeigen() {
  $("ton").setAttribute("aria-pressed", String(zustand.ton));
  $("ton").textContent = zustand.ton ? "Stimme an" : "Stimme aus";
}
$("ton").addEventListener("click", () => {
  zustand.ton = !zustand.ton;
  schreiben("kp-ton", zustand.ton ? "an" : "aus");
  if (!zustand.ton) leise();
  tonAnzeigen();
});
if (!kannSprechen) $("ton").hidden = true;

// ---------- Start ----------
tonAnzeigen();
mikroBereit();
(async () => {
  if (zustand.code) {
    try { await anmelden(zustand.code); return; } catch { loeschen("kp-code"); }
  }
  zeige("s-zugang");
})();
