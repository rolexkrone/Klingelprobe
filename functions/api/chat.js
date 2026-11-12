import { PERSONAS, SCHWIERIGKEIT, systemPromptGespraech } from "../../lib/personas.js";
import {
  GRENZEN, STANDARD_MODELLE, json, fehler, zugangPruefen, verlaufPruefen, alsNachrichten, claude, antwortAufbereiten,
} from "../../lib/api.js";

// POST /api/chat – nächste Antwort des Kunden.
// Eingabe: { persona, schwierigkeit, verlauf } – der Verlauf endet mit einer Nachricht des Verkäufers.
// Ausgabe: { text, ende: null | "termin" | "tuer_zu" }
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
  const schwierigkeit = SCHWIERIGKEIT[eingabe.schwierigkeit] ? eingabe.schwierigkeit : "mittel";

  const problem = verlaufPruefen(eingabe.verlauf);
  if (problem) return fehler(problem);
  if (eingabe.verlauf.at(-1).rolle !== "verkaeufer") return fehler("Der Verkäufer ist am Zug.");

  let text;
  try {
    text = await claude(env, {
      model: env.CHAT_MODEL || STANDARD_MODELLE.gespraech,
      system: systemPromptGespraech(persona, schwierigkeit),
      messages: alsNachrichten(eingabe.verlauf),
      max_tokens: GRENZEN.maxTokensGespraech,
    });
  } catch (e) {
    return fehler(e.message, 502);
  }

  return json(antwortAufbereiten(text));
}
