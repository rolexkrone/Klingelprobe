// Lokaler Testserver: liefert public/ aus und beantwortet /api/* mit den echten Funktionen.
// Ohne ANTHROPIC_API_KEY antwortet eine Test-KI mit festen Sätzen, so lässt sich die Oberfläche ohne Kosten prüfen.
// Start: node test/dev-server.mjs   →  http://localhost:8788  (Zugangscode: test)
import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { onRequestPost as chat } from "../functions/api/chat.js";
import { onRequestPost as evaluate } from "../functions/api/evaluate.js";
import { onRequestGet as personas } from "../functions/api/personas.js";

const wurzel = fileURLToPath(new URL("../public/", import.meta.url));
const echt = Boolean(process.env.ANTHROPIC_API_KEY);
const env = { ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY || "test", ACCESS_CODE: process.env.ACCESS_CODE || "test" };

if (!echt) {
  let runde = 0;
  const saetze = [
    "(seufzt) Des lohnt si doch nimmer, i bin zu alt für so was.",
    "Ja freilich, um was denn sonst? Des Geld seh i doch nie wieder.",
    "Hm. Wenn's so wär … na, dann müsst i halt mit meiner Rosi reden.",
    "Donnerstag Nachmittag, wenn d'Rosi da is. Aber nix unterschreiben! Pfiat Ihna. [TERMIN]",
  ];
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    const istAuswertung = body.model.includes("sonnet");
    const text = istAuswertung
      ? JSON.stringify({
          punkte: 72, ergebnis: "Termin vereinbart",
          phasen: [
            { name: "Einstieg", punkte: 4, kommentar: "Name und Grund genannt, kurz und freundlich." },
            { name: "Einwand verstehen", punkte: 4, kommentar: "„Ihnen geht es rein darum, dass sich das nicht mehr auszahlt, richtig?“ – sauber gespiegelt." },
            { name: "Einwand isolieren", punkte: 3, kommentar: "Bedingung gestellt, aber ohne den Verkaufserlös fürs Haus." },
            { name: "Motiv finden", punkte: 2, kommentar: "Familie und Erben kamen nicht vor." },
            { name: "Termin", punkte: 5, kommentar: "Termin mit der Ehefrau vereinbart." },
          ],
          gut: "Du hast den Einwand nicht bekämpft, sondern gespiegelt: „Ihnen geht es rein darum …, richtig?“",
          verlorenAn: "Bei der Frage nach dem Preis hättest du ihn fast verloren, weil du sofort Zahlen genannt hast.",
          besser: [
            "Mal angenommen, es würde sich sogar noch rechnen und das Haus wäre für Ihre Kinder mehr wert – gäbe es dann noch etwas, das dagegen spricht?",
            "Wer soll das Haus denn später mal bekommen?",
            "Damit Ihre Frau gleich mitentscheiden kann – passt Ihnen Donnerstagnachmittag besser oder Freitag?",
          ],
        })
      : saetze[Math.min(runde++, saetze.length - 1)];
    await new Promise((r) => setTimeout(r, 400));
    if (body.tools) {
      return new Response(JSON.stringify({ content: [{ type: "tool_use", id: "t1", name: body.tools[0].name, input: JSON.parse(text) }] }), { status: 200 });
    }
    return new Response(JSON.stringify({ content: [{ type: "text", text }] }), { status: 200 });
  };
}

const typen = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };

http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const teile = [];
  for await (const t of req) teile.push(t);
  const request = new Request(url, { method: req.method, headers: req.headers, body: teile.length ? Buffer.concat(teile) : undefined });

  let antwort;
  if (url.pathname === "/api/chat" && req.method === "POST") antwort = await chat({ request, env });
  else if (url.pathname === "/api/evaluate" && req.method === "POST") antwort = await evaluate({ request, env });
  else if (url.pathname === "/api/personas") antwort = await personas({ request, env });
  else {
    const pfad = normalize(join(wurzel, url.pathname === "/" ? "index.html" : url.pathname));
    if (!pfad.startsWith(wurzel)) { res.writeHead(403).end(); return; }
    try {
      const inhalt = await readFile(pfad);
      res.writeHead(200, { "content-type": typen[extname(pfad)] || "application/octet-stream" }).end(inhalt);
    } catch { res.writeHead(404).end("Nicht gefunden"); }
    return;
  }
  res.writeHead(antwort.status, Object.fromEntries(antwort.headers)).end(Buffer.from(await antwort.arrayBuffer()));
}).listen(8788, () => console.log(`Klingelprobe läuft auf http://localhost:8788 (${echt ? "echte Claude-API" : "Test-KI"})`));
