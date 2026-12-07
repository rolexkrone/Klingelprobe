# Klingelprobe

KI-Trainingspartner für Haustürgespräche im Energievertrieb (Photovoltaik, Speicher, Wärmepumpe).
Verkäufer üben per Sprache oder Text gegen realistische Kunden-Personas und bekommen danach eine Auswertung.

**Stand:** Pilot mit 15 Personas: vier Kundentypen (Rot, Blau, Gelb, Grün) mit je drei Varianten plus drei Einwand-Klassiker. Zufallsmodus zum Typ-Erkennen. Zugang per gemeinsamem Code.

## So kommt die App online (einmalig, ca. 15 Minuten)

### 1. Claude-API-Schlüssel holen
1. Auf <https://console.anthropic.com> ein Konto anlegen.
2. Unter **Billing** ca. 5 $ Guthaben aufladen – das reicht für mehrere hundert Übungsgespräche.
3. Unter **API Keys** → **Create Key**, Name `klingelprobe`. Den Schlüssel kopieren (er wird nur einmal angezeigt) und **niemandem schicken, auch nicht in einen Chat**.
4. Empfehlung: Unter **Limits** ein Monatslimit setzen, z. B. 20 $.

### 2. Bei Cloudflare veröffentlichen
1. Auf <https://dash.cloudflare.com> ein kostenloses Konto anlegen.
2. **Workers & Pages** → **Create** → Reiter **Pages** → **Connect to Git** → GitHub verbinden → Repository `klingelprobe` wählen.
3. Build-Einstellungen:
   - Framework preset: **None**
   - Build command: *leer lassen*
   - Build output directory: `public`
4. Unter **Environment variables** zwei Variablen anlegen, beide als **Encrypt/Secret**:
   - `ANTHROPIC_API_KEY` = der Schlüssel aus Schritt 1
   - `ACCESS_CODE` = ein Zugangscode für dein Team, z. B. ein Wort plus Zahl
5. **Save and Deploy**. Nach ca. einer Minute läuft die App unter `https://klingelprobe.pages.dev` (oder ähnlich).

Jede Änderung, die im GitHub-Projekt landet, geht danach automatisch online.

## Benutzen
- Adresse im Handy oder Laptop öffnen, Zugangscode eingeben, Kunden wählen, klingeln.
- **Sprechen** geht in Chrome und Edge (Laptop, Android). Auf dem iPhone wird getippt, die Antworten werden trotzdem vorgelesen.
- „Beenden & auswerten“ jederzeit – oder das Gespräch endet von selbst mit Termin oder zugemachter Tür.

## Kosten pro Gespräch (ca.)
- Gespräch: Claude Haiku 5.5 – Bruchteile eines Cents pro Antwort.
- Auswertung: Claude Sonnet 5.5 – ca. 1–2 Cent pro Auswertung.
- Sprache im Pilot: kostenlos über den Browser.

## Technik
- `public/` – Web-App (HTML, CSS, JavaScript ohne Frameworks)
- `functions/api/` – Server-Funktionen auf Cloudflare Pages: `personas`, `chat`, `evaluate`
- `lib/personas.js` – Einwand-Klassiker, Schwierigkeitsstufen und Bewertungsraster
- `lib/kundentypen.js` – die vier Kundentypen Rot, Blau, Gelb, Grün mit je drei Varianten
- `lib/api.js` – Zugangscode, Prüfungen, Aufruf der Claude-API
- Optionale Variablen: `CHAT_MODEL`, `EVAL_MODEL`

Lokal testen ohne API-Kosten: `node test/dev-server.mjs` → <http://localhost:8788>, Zugangscode `test`.
Tests: `npm test`.

## Datenschutz im Pilot
Nur mit dem eigenen Team und ohne echte Kundendaten nutzen. Die Spracherkennung von Chrome läuft über Google-Server.
Vor dem Verkauf an Kunden: Impressum, Datenschutzerklärung, Auftragsverarbeitung mit Anthropic und Cloudflare, Spracherkennung über einen eigenen Dienst.
