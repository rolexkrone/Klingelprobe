import { personaListe, typenListe } from "../../lib/personas.js";
import { json, zugangPruefen } from "../../lib/api.js";

// GET /api/personas – Kunden-Personas und Kundentypen; dient zugleich als Prüfung des Zugangscodes.
export async function onRequestGet({ request, env }) {
  const verweigert = zugangPruefen(request, env);
  if (verweigert) return verweigert;
  return json({ personas: personaListe(), typen: typenListe() });
}
