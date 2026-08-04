# Teamchallenge

Kooperativer Challenge-Tracker für kleine Gruppen (3–8 Personen), die an einem
Wochenende gemeinsam Ziele abarbeiten. Kein Wettbewerb gegeneinander – alle
Beiträge zahlen auf ein Teamziel ein ("zusammen 200 Dreier treffen").

**Stack:** statische SPA (Vanilla JS, ES-Module, Vite) auf Vercel +
Supabase (Postgres, Auth, Realtime, Storage). Kein eigenes Backend – der
Browser spricht direkt mit Supabase, die Sicherheit liegt vollständig in den
RLS-Policies. Nutzung wird über Vercel Web Analytics erfasst (cookiefrei).

---

## Schnellstart

```bash
npm install
cp .env.example .env.local     # URL + Anon-Key eintragen
npm run dev                    # http://localhost:5173
```

Ohne konfiguriertes Supabase zeigt die Startseite eine Setup-Anleitung statt
einer kaputten App.

| Befehl | Wirkung |
|---|---|
| `npm run dev` | Dev-Server mit Hot Reload |
| `npm run build` | Produktions-Build nach `dist/` |
| `npm run preview` | gebauten Stand lokal testen |
| `npm test` | Unit-Tests der Fortschrittslogik (`node --test`) |

---

## Supabase einrichten

1. **Projekt anlegen** auf [supabase.com](https://supabase.com).
2. **Migrationen ausführen** – im SQL-Editor nacheinander einfügen und starten:
   - `supabase/migrations/0001_init.sql` (Tabellen, Views, RLS, RPCs, Realtime)
   - `supabase/migrations/0002_storage.sql` (Bucket `proofs` + Policies)
   - `supabase/migrations/0003_entry_timespan.sql` (Zeitraum pro Eintrag)

   Mit CLI alternativ: `supabase db push`.
3. **Anonyme Anmeldung aktivieren**: Auth → Providers → *Anonymous sign-ins*.
   Ohne das kommt niemand rein – die App nutzt ausschließlich anonyme Sessions.
4. **RLS prüfen** (dringend empfohlen): `supabase/tests/rls_check.sql` im
   SQL-Editor ausführen. Das Skript simuliert zwei verschiedene User und
   schlägt mit einer Exception fehl, sobald User B fremde Daten sieht. Es endet
   mit `ROLLBACK`, hinterlässt also keine Testdaten.
5. **Keys kopieren**: Project Settings → API → `Project URL` und `anon public`.

Realtime und der Storage-Bucket werden von den Migrationen mit angelegt; im
Dashboard ist dafür nichts weiter zu klicken.

### Warum der Anon-Key öffentlich sein darf

Er identifiziert nur das Projekt, nicht den Nutzer. Jeder Zugriff läuft durch
die RLS-Policies, deren Basis-Prädikat immer „Nutzer ist Mitglied dieses
Events" ist (`is_event_member()`). Beide Aggregat-Views sind auf
`security_invoker = on` gesetzt – ohne das würden Views die RLS umgehen und
alle Events für alle lesbar machen. Das ist der häufigste Fehler bei diesem
Setup und wird von `rls_check.sql` explizit getestet.

---

## Deployment auf Vercel

1. Repo verbinden, Framework Preset: **Vite** (wird automatisch erkannt).
2. Environment Variables setzen: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.
   Beide werden zur *Build*-Zeit eingebacken – nach einer Änderung neu deployen.
3. `vercel.json` liegt bei: SPA-Rewrites, `cleanUrls`, Cache-Header für
   gehashte Assets und `no-cache` für den Service Worker.

**Umgebungstrennung:** Zwei Supabase-Projekte anlegen (dev/prod) und die
Variablen in Vercel getrennt für *Preview* und *Production* setzen. Sonst
zerschießen Tests die echten Wochenend-Daten.

### Web Analytics

`@vercel/analytics` ist eingebunden (`src/lib/analytics.js`) und läuft, sobald
Web Analytics im Vercel-Projekt aktiviert ist – es ist nichts weiter zu
konfigurieren. Lokal und in `npm run dev` ist es bewusst aus, damit
Entwicklungs-Sessions die Zahlen nicht verfälschen.

Zwei Dinge waren dafür nötig:

- **Hash-Routing.** Das Vercel-Skript erkennt Seitenwechsel an
  `pushState`/`popstate`. Diese App wechselt Ansichten über den Hash, was davon
  nichts auslöst – gezählt würden sonst nur `/` und `/app`. Ein
  `hashchange`-Listener meldet die Unterseiten deshalb selbst.
- **UUIDs in Routen.** `#/c/<uuid>` wird zu `#/c/:id` normalisiert, sonst
  entstünde pro Challenge ein eigener Eintrag in der Statistik. Der konkrete
  Pfad bleibt als `path` erhalten, gruppiert wird nach `route`.

Der Service Worker lässt `/_vercel/*` bewusst unangetastet – weder Skript noch
Beacons dürfen aus dem Cache kommen.

Speed Insights ist ein separates Vercel-Produkt und *nicht* eingebaut. Falls
gewünscht: im Dashboard aktivieren, `npm i @vercel/speed-insights` und in
`src/lib/analytics.js` einen `injectSpeedInsights()`-Aufruf ergänzen.

---

## Aufbau

```
index.html            Onboarding: Event erstellen / beitreten / "Wer bist du?"
app.html              SPA-Shell, Routing per Hash (#/c/:id, #/new, #/stats …)
src/
├── supabase.js       Client-Init + lesbare Fehlermeldungen
├── auth.js           anonyme Session, lokale Merker (Event, "Ich")
├── state.js          zentraler State, Selektoren, Pub/Sub, Realtime-Abo
├── api/              events · participants · challenges · entries
├── lib/
│   ├── metrics.js    Fortschrittslogik – die einzige Stelle mit Metrik-Regeln
│   ├── offlineQueue.js  IndexedDB-Queue mit Backoff-Retry
│   ├── routes.js     Hash-Routing
│   ├── split.js      Wert verlustfrei auf mehrere Personen aufteilen
│   ├── format.js     Zahlen, Zeiten, Countdown, HTML-Escaping
│   ├── confetti.js   Canvas-Konfetti beim Erreichen einer Challenge
│   ├── pwa.js        Service-Worker-Registrierung
│   ├── analytics.js  Vercel Web Analytics inkl. Hash-Routen-Tracking
│   └── dom.js        kleine Helfer (Delegation, Haptik, Doppelklick-Schutz)
├── components/       progressBar · quickEntry · entryList · chart · ring ·
│                     challengeCard · avatar · sheet · toast
├── views/            dashboard · challengeDetail · challengeForm ·
│                     participants · stats
├── data/templates.js 45 Challenge-Vorlagen über alle Metrik-Typen
└── styles/main.css   Dark Mode, Touch-Targets ≥ 48 px
public/               manifest.json, sw.js, Icons
supabase/             migrations/ + tests/
tests/                Unit-Tests für metrics.js
```

---

## Datenmodell in einem Satz

Statt einer Tabelle pro Challenge-Art beschreibt ein **`metric_type`** plus
Zielwert jede Challenge, und *alle* Fortschritte landen in einer einzigen
`entries`-Tabelle.

| `metric_type` | Bedeutung | Erfasste Felder |
|---|---|---|
| `cumulative` | Werte addieren sich zum Teamziel | `value` |
| `hit_rate` | Treffer bei gezählten Versuchen | `value`, `attempts` |
| `streak` | längste ununterbrochene Serie zählt (Maximum, nicht Summe) | `value` |
| `per_person` | jede Person muss ihr Ziel einzeln erreichen | `value` |
| `duration` | Zeit, in Sekunden gespeichert | `value` |
| `binary` | geschafft / nicht geschafft, mit Fehlversuch-Zähler | Challenge-`status` + ein Eintrag pro Versuch |
| `checklist` | Teilaufgaben, alle müssen abgehakt werden | `checklist_item_id` |

Die Regeln pro Typ stehen ausschließlich in `src/lib/metrics.js`
(`computeProgress`) und sind dort mit Tests abgedeckt.

**Zu den Views:** `challenge_progress` und `participant_progress` werden von
den Migrationen angelegt und sind für Auswertungen per SQL da. Die App
berechnet den Fortschritt bewusst clientseitig aus den Roh-Entries – nur so
lässt sich beim Realtime-Update eine einzelne Card gezielt patchen, statt bei
jeder Änderung neu abzufragen. Bei 3–8 Personen ist die Datenmenge trivial.

---

## Einträge erfassen

Das Quick-Entry-Sheet ist das wichtigste Element der App – es muss in unter
fünf Sekunden bedienbar sein, einhändig, am Spielfeldrand.

**Mehrere Personen pro Eintrag.** Die Teilnehmer-Chips sind eine
Mehrfachauswahl. Sobald mehr als eine Person ausgewählt ist, erscheint ein
Umschalter:

- **Aufteilen** – der eingegebene Wert wird gleichmäßig verteilt („wir haben zu
  zweit 50 Körbe geworfen" → je 25). Rundung geht dabei nicht verloren, die
  Summe der Teile ergibt exakt den Ausgangswert.
- **Jedem voll** – jede Person bekommt den vollen Wert („alle drei haben je 20
  Klimmzüge gemacht"). Bei `per_person` ist das die Voreinstellung.

Technisch entsteht pro Person ein eigener Eintrag. Dadurch bleiben die
Anteils-Darstellung und das Löschen einzelner Beiträge korrekt.

**Fehlversuche bei `binary`.** „Nicht geschafft" schreibt einen Fehlversuch und
lässt die Challenge offen – beliebig oft. Angezeigt wird währenddessen
„3 Fehlversuche bisher", nach dem Erfolg „Geschafft im 4. Versuch
(3 × danebengegangen)". Ein Versuch ist ein Team-Ereignis und zählt deshalb
genau einmal, unabhängig davon, wie viele mitgemacht haben. Endgültig
aufgeben lässt sich eine Challenge über das ⋯-Menü.

**Zeitraum statt Zeitpunkt.** Unter „Zeitraum, Notiz & Foto" lassen sich Von-
und Bis-Uhrzeit angeben („10:15 – 11:00"); das Log zeigt dann den Zeitraum
statt „vor 3 Min". Leer gelassen zählt schlicht der Moment des Speicherns.
Über Mitternacht wird erkannt. Bei Zeit-Challenges ergibt sich die Dauer
automatisch aus Von und Bis, und die Stoppuhr füllt beide Felder selbst.

---

## Offline & Realtime

**Offline** ist der kritische Fall: In Sporthallen und Bowlingcentern ist die
Verbindung schlecht, und verlorene Eingaben sind der schlimmste Failure-Mode.
Deshalb:

1. Jeder Entry bekommt seine UUID **im Browser** und geht sofort optimistisch
   in den State – die UI wartet nie auf das Netz.
2. Parallel landet der Job in einer IndexedDB-Queue.
3. Upload mit exponentiellem Backoff, zusätzlich getriggert vom `online`-Event
   und beim Zurückwechseln zur App.
4. Weil die UUID vom Client kommt, ist der Insert idempotent: Ein doppelter
   Upload nach Reconnect kollidiert am Primary Key und wird ignoriert
   (`upsert` mit `ignoreDuplicates`).
5. In der Kopfzeile steht, wie viele Einträge noch ausstehen.

**Realtime** abonniert `entries`, `challenges`, `participants` und
`checklist_items` pro Event. Eingehende Änderungen patchen gezielt die
betroffene Card (Balken animiert von alt auf neu), statt die Liste neu zu
rendern – sonst flackert das Dashboard bei jedem Eintrag der anderen.

---

## PWA

`manifest.json` (standalone, Icons 192/512, maskable), iOS-Meta-Tags und ein
Service Worker mit klarer Regel: **Supabase-Requests werden nie gecacht.**
Gehashte Build-Assets laufen Cache-First, HTML-Navigationen Network-First mit
Cache-Fallback – so startet die App offline, zieht nach einem Deploy aber
sofort die neue Version.

---

## Getestet

`npm test` deckt die Fortschrittslogik ab, insbesondere die Fälle, die leicht
falsch implementiert werden:

- `hit_rate` mit 0 Versuchen (keine Division durch null)
- `streak` liefert das Maximum, nicht die Summe
- `per_person` gilt erst als geschafft, wenn **alle** ihr Ziel erreicht haben
- `checklist` zählt doppelte Einträge nur einmal
- Prozentwerte werden bei 100 gekappt, Anteile summieren sich auf 1
- `binary` zählt Fehlversuche und meldet den erfolgreichen Anlauf
- das Aufteilen eines Werts auf mehrere Personen verliert nichts durch Rundung
- Analytics-Routen werden normalisiert (UUIDs raus)

Zusätzlich wurde der komplette Nutzerfluss in Chromium gegen ein gemocktes
Backend durchgespielt: Event anlegen → Teilnehmer → Challenge aus Vorlage →
Quick-Entry inkl. Tally-Modus → Undo → Eintrag auf zwei Personen aufteilen →
Fehlversuche und Erfolg bei `binary` → Zeitraum von–bis → Dashboard →
Statistik. Dabei wird auch geprüft, dass die Hash-Navigation tatsächlich
Pageviews an Analytics meldet.

Was **nur gegen echtes Supabase** prüfbar ist und vor dem ersten Einsatz einmal
manuell getestet werden sollte:

- `rls_check.sql` ausführen (fremde Events müssen unsichtbar sein)
- zwei Geräte im selben Event: Eintrag erscheint in unter 2 Sekunden
- Flugmodus an → Eintrag erfassen → Flugmodus aus → Eintrag erscheint auf dem
  zweiten Gerät, genau einmal
- Installation als PWA auf iOS und Android
