import { PERSONAS, systemPromptAuswertung } from "../../lib/personas.js";
import {
  GRENZEN, STANDARD_MODELLE, json, fehler, zugangPruefen, verlaufPruefen, alsMitschrift, claudeWerkzeug, auswertungPruefen,
} from "../../lib/api.js";

// POST /api/evaluate – Auswertung eines beendeten Gesprächs.
// Eingabe: { persona, verlauf, ende }  Ausgabe: das Bewertungsobjekt aus systemPromptAuswertung.
export async function onRequestPost({ request, env }) {
  const verweigert = zugangPruefen(request, env);
  if (verweigert) return verweigert;

  let eingabe;
  try {
    eingabe = await request.json();
  } catch {
    return fehler("Anfrage ist kein gültiges JSON.");
  }

  const persona = PERSONAS[eingabe.persona];
  if (!persona) return fehler("Unbekannter Kunden-Typ.");

  const problem = verlaufPruefen(eingabe.verlauf);
  if (problem) return fehler(problem);
  if (!eingabe.verlauf.some((n) => n.rolle === "verkaeufer")) {
    return fehler("Es gibt noch nichts auszuwerten – sag zuerst etwas.");
  }

  const ausgang = { termin: "Der Kunde hat einem Termin zugestimmt.", tuer_zu: "Der Kunde hat die Tür zugemacht." }[eingabe.ende]
    || "Der Verkäufer hat das Gespräch selbst beendet.";

  let roh;
  try {
    roh = await claudeWerkzeug(env, {
      model: env.EVAL_MODEL || STANDARD_MODELLE.auswertung,
      system: systemPromptAuswertung(persona),
      messages: [{
        role: "user",
        content: `Mitschrift des Übungsgesprächs:\n\n${alsMitschrift(eingabe.verlauf, persona.name)}\n\nAusgang: ${ausgang}`,
      }],
      max_tokens: GRENZEN.maxTokensAuswertung,
      werkzeug: AUSWERTUNG_WERKZEUG,
    });
  } catch (e) {
    console.log("Auswertung fehlgeschlagen:", e.message);
    if (e.message.startsWith("Claude-API")) return fehler(e.message, 502);
    return fehler("Die Auswertung konnte nicht gelesen werden. Bitte nochmal versuchen.", 502);
  }

  return json(auswertungPruefen(roh));
}

const AUSWERTUNG_WERKZEUG = {
  name: "auswertung_speichern",
  description: "Speichert die Auswertung des Übungsgesprächs.",
  input_schema: {
    type: "object",
    properties: {
      punkte: { type: "integer", description: "Gesamtpunktzahl 0 bis 100" },
      ergebnis: { type: "string", enum: ["Termin vereinbart", "Tür zu", "offen"] },
      phasen: {
        type: "array",
        items: {
          type: "object",
          properties: {
            name: { type: "string" },
            punkte: { type: "integer", description: "0 bis 5" },
            kommentar: { type: "string", description: "ein Satz" },
          },
          required: ["name", "punkte", "kommentar"],
        },
      },
      gut: { type: "string", description: "zwei Sätze, was gut lief, mit Zitat" },
      verlorenAn: { type: "string", description: "ein Satz, wo der Kunde zugemacht hat oder hätte zumachen können; leer, wenn es keine Stelle gab" },
      besser: { type: "array", items: { type: "string" }, description: "drei konkrete bessere Sätze" },
    },
    required: ["punkte", "ergebnis", "phasen", "gut", "verlorenAn", "besser"],
  },
};
