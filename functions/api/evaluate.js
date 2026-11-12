import { PERSONAS, systemPromptAuswertung } from "../../lib/personas.js";
import {
  GRENZEN, STANDARD_MODELLE, json, fehler, zugangPruefen, verlaufPruefen, alsMitschrift, claude, jsonAusText, auswertungPruefen,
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

  let text;
  try {
    text = await claude(env, {
      model: env.EVAL_MODEL || STANDARD_MODELLE.auswertung,
      system: systemPromptAuswertung(persona),
      messages: [{
        role: "user",
        content: `Mitschrift des Übungsgesprächs:\n\n${alsMitschrift(eingabe.verlauf, persona.name)}\n\nAusgang: ${ausgang}`,
      }],
      max_tokens: GRENZEN.maxTokensAuswertung,
    });
  } catch (e) {
    return fehler(e.message, 502);
  }

  try {
    return json(auswertungPruefen(jsonAusText(text)));
  } catch {
    return fehler("Die Auswertung konnte nicht gelesen werden. Bitte nochmal versuchen.", 502);
  }
}
