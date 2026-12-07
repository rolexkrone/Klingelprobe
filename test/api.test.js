// Tests der Server-Funktionen mit einer nachgebauten Claude-API (kein echter Schlüssel nötig).
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { onRequestPost as chat } from "../functions/api/chat.js";
import { onRequestPost as evaluate } from "../functions/api/evaluate.js";
import { onRequestGet as personas } from "../functions/api/personas.js";
import { PERSONAS, systemPromptGespraech } from "../lib/personas.js";

const env = { ANTHROPIC_API_KEY: "test-key", ACCESS_CODE: "tuer123" };
let letzteAnfrage = null;
let naechsteAntwort = "Hm. Und was wollen's jetzt genau?";
let werkzeugAntwort = null;

beforeEach(() => {
  letzteAnfrage = null;
  globalThis.fetch = async (url, init) => {
    letzteAnfrage = { url, ...init, body: JSON.parse(init.body) };
    const b = letzteAnfrage.body;
    if (b.output_config && werkzeugAntwort) {
      return new Response(JSON.stringify({ content: [{ type: "text", text: JSON.stringify(werkzeugAntwort) }], stop_reason: "end_turn" }), { status: 200 });
    }
    return new Response(JSON.stringify({ content: [{ type: "text", text: naechsteAntwort }] }), { status: 200 });
  };
});

function anfrage(daten, code = "tuer123") {
  return new Request("https://x/api", {
    method: "POST",
    headers: { "content-type": "application/json", "x-access-code": code },
    body: JSON.stringify(daten),
  });
}

const verlauf = [
  { rolle: "kunde", text: PERSONAS.huber.eroeffnung },
  { rolle: "verkaeufer", text: "Grüß Gott, Kleylein mein Name, ich bin wegen Photovoltaik in der Straße unterwegs." },
];

test("falscher Zugangscode wird abgelehnt", async () => {
  const r = await chat({ request: anfrage({ persona: "huber", verlauf }, "falsch"), env });
  assert.equal(r.status, 401);
  assert.equal(letzteAnfrage, null, "es darf kein API-Aufruf passieren");
});

test("fehlender Schlüssel meldet sich verständlich", async () => {
  const r = await chat({ request: anfrage({ persona: "huber", verlauf }), env: { ACCESS_CODE: "tuer123" } });
  assert.equal(r.status, 500);
  assert.match((await r.json()).fehler, /ANTHROPIC_API_KEY/);
});

test("Gespräch: richtiges Modell, Rollen und Persona im Systemprompt", async () => {
  const r = await chat({ request: anfrage({ persona: "huber", schwierigkeit: "schwer", verlauf }), env });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { text: naechsteAntwort, ende: null });
  const b = letzteAnfrage.body;
  assert.equal(letzteAnfrage.headers["x-api-key"], "test-key");
  assert.equal(b.model, "claude-haiku-5-5");
  assert.deepEqual(b.messages.map((m) => m.role), ["user", "assistant", "user"]);
  assert.match(b.system, /Josef Huber/);
  assert.match(b.system, /SCHWER/);
});

test("Marker [TERMIN] und [ENDE] werden erkannt und entfernt", async () => {
  naechsteAntwort = "Passt, dann Donnerstag um drei, wenn d'Rosi da is. Pfiat Ihna. [TERMIN]";
  let j = await (await chat({ request: anfrage({ persona: "huber", verlauf }), env })).json();
  assert.equal(j.ende, "termin");
  assert.doesNotMatch(j.text, /\[/);
  naechsteAntwort = "(macht die Tür zu) [ENDE]";
  j = await (await chat({ request: anfrage({ persona: "huber", verlauf }), env })).json();
  assert.equal(j.ende, "tuer_zu");
  naechsteAntwort = "Hm. Und was wollen's jetzt genau?";
});

test("ungültige Verläufe werden abgelehnt", async () => {
  const falsch = [
    [],
    [{ rolle: "verkaeufer", text: "Hallo" }],
    [{ rolle: "kunde", text: "Ja?" }],                                   // Verkäufer ist nicht am Zug
    [{ rolle: "kunde", text: "Ja?" }, { rolle: "verkaeufer", text: "x".repeat(1300) }],
    [{ rolle: "kunde", text: "Ja?" }, { rolle: "kunde", text: "Hallo" }],
  ];
  for (const v of falsch) {
    const r = await chat({ request: anfrage({ persona: "huber", verlauf: v }), env });
    assert.equal(r.status, 400, JSON.stringify(v).slice(0, 60));
  }
  const r = await chat({ request: anfrage({ persona: "unbekannt", verlauf }), env });
  assert.equal(r.status, 400);
  assert.equal(letzteAnfrage, null);
});

test("Auswertung: festes JSON-Schema wird angefordert und gelesen", async () => {
  werkzeugAntwort = {
    punkte: 64, ergebnis: "Termin vereinbart",
    phasen: [{ name: "Einstieg", punkte: 4, kommentar: 'Er sagte "Grüß Gott" – freundlich.' }],
    gut: 'Zitat mit "geraden" Anführungszeichen geht jetzt.', verlorenAn: "", besser: ["a", "b", "c"],
  };
  const r = await evaluate({ request: anfrage({ persona: "kraemer", verlauf, ende: "termin" }), env });
  assert.equal(r.status, 200);
  const a = await r.json();
  assert.equal(a.punkte, 64);
  assert.match(a.gut, /"geraden"/);
  assert.equal(letzteAnfrage.body.tool_choice, undefined);
  assert.equal(letzteAnfrage.body.output_config.format.type, "json_schema");
  assert.equal(letzteAnfrage.body.output_config.format.schema.required.includes("phasen"), true);
  werkzeugAntwort = null;
});

test("Auswertung: JSON als Text wird notfalls gelesen und begrenzt", async () => {
  naechsteAntwort = 'Hier die Auswertung:\n{"punkte": 140, "ergebnis": "Tür zu", "phasen": [{"name":"Einstieg","punkte":9,"kommentar":"Kurz und freundlich."}], "gut": "Name genannt.", "verlorenAn": "", "besser": ["a","b","c","d"]}';
  const r = await evaluate({ request: anfrage({ persona: "schulz", verlauf, ende: "tuer_zu" }), env });
  assert.equal(r.status, 200);
  const a = await r.json();
  assert.equal(a.punkte, 100);
  assert.equal(a.phasen[0].punkte, 5);
  assert.equal(a.besser.length, 3);
  assert.equal(letzteAnfrage.body.model, "claude-sonnet-5-5");
  assert.match(letzteAnfrage.body.messages[0].content, /Verkäufer: Grüß Gott/);
  assert.match(letzteAnfrage.body.messages[0].content, /Tür zugemacht/);
  assert.match(letzteAnfrage.body.system, /umzuentscheiden/);
  naechsteAntwort = "Hm. Und was wollen's jetzt genau?";
});

test("Auswertung ohne Verkäufer-Satz wird abgelehnt", async () => {
  const r = await evaluate({ request: anfrage({ persona: "bauer", verlauf: [verlauf[0]] }), env });
  assert.equal(r.status, 400);
});

test("Fehler der Claude-API kommt verständlich an", async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: "credit balance is too low" } }), { status: 400 });
  const r = await chat({ request: anfrage({ persona: "bauer", verlauf }), env });
  assert.equal(r.status, 502);
  assert.match((await r.json()).fehler, /credit balance/);
});

test("Personenliste verrät keine verdeckten Profile", async () => {
  const r = await personas({ request: new Request("https://x/api/personas", { headers: { "x-access-code": "tuer123" } }), env });
  const { personas: liste, typen } = await r.json();
  assert.equal(liste.length, 15);
  assert.deepEqual(typen.map((t) => t.id), ["rot", "blau", "gelb", "gruen"]);
  for (const t of typen) assert.equal(liste.filter((p) => p.typ === t.id).length, 3);
  for (const p of liste) { assert.equal(p.profil, undefined); assert.equal(p.lage, undefined); }
});

test("jede Persona erzeugt einen vollständigen Systemprompt", () => {
  for (const p of Object.values(PERSONAS)) {
    const s = systemPromptGespraech(p, "mittel");
    assert.match(s, /\[TERMIN\]/);
    assert.ok(s.length < 12000);
  }
});

test("Kundentypen: Verhalten im Gespräch und eigene Phase in der Auswertung", async () => {
  const { PERSONAS: alle, systemPromptAuswertung } = await import("../lib/personas.js");
  for (const [id, typWort] of [["kraemer", "ROTER"], ["seidl", "BLAUER"], ["brandl", "GELBER"], ["schmid", "GRÜNER"]]) {
    assert.match(systemPromptGespraech(alle[id], "mittel"), new RegExp(typWort));
    const a = systemPromptAuswertung(alle[id]);
    assert.match(a, /Auf den Typ eingestellt/);
    assert.match(a, /Das verliert diesen Typ/);
  }
  assert.doesNotMatch(systemPromptAuswertung(alle.huber), /Auf den Typ eingestellt/);
});

test("lange Gespräche: Gespräch endet bei 80 Nachrichten, Auswertung nimmt sie trotzdem", async () => {
  const lang = [];
  for (let i = 0; i < 81; i++) lang.push({ rolle: i % 2 === 0 ? "kunde" : "verkaeufer", text: "Satz " + i });
  lang.push({ rolle: "verkaeufer", text: "Letzter Satz" });
  let r = await chat({ request: anfrage({ persona: "huber", verlauf: lang }), env });
  assert.equal(r.status, 400);
  assert.match((await r.json()).fehler, /zu lang\. Bitte beenden/);
  werkzeugAntwort = { punkte: 50, ergebnis: "offen", phasen: [], gut: "x", verlorenAn: "", besser: [] };
  r = await evaluate({ request: anfrage({ persona: "huber", verlauf: lang.slice(0, 81) }), env });
  assert.equal(r.status, 200);
  werkzeugAntwort = null;
});
