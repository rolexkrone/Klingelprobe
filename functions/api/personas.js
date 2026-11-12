import { personaListe } from "../../lib/personas.js";
import { json, zugangPruefen } from "../../lib/api.js";

// GET /api/personas – Liste der Kunden-Typen; dient zugleich als Prüfung des Zugangscodes.
export async function onRequestGet({ request, env }) {
  const verweigert = zugangPruefen(request, env);
  if (verweigert) return verweigert;
  return json({ personas: personaListe() });
}
