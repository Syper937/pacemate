# Pacemate – persönlicher Laufplaner

Pacemate plant Läufe vom 5-km-Lauf bis zum Marathon: Termine, Strecke mit Karte und Höhenprofil (GPX), Anmeldung, Startunterlagen, Ergebnisse und die eigene Entwicklung.

**App öffnen:** https://syper937.github.io/pacemate/

## Auf den Homebildschirm legen

- **iPhone/iPad (Safari):** Seite öffnen → Teilen-Symbol → „Zum Home-Bildschirm“.
- **Android (Chrome):** Seite öffnen → Menü ⋮ → „App installieren“ bzw. „Zum Startbildschirm hinzufügen“.

Danach startet Pacemate wie eine eigene App im Vollbild und funktioniert auch offline.

## Lauf eintragen

„+ Lauf anlegen“ öffnet die Suche in den hinterlegten Läufen: Name oder Ort eintippen, Strecke antippen, fertig. Ist der Lauf nicht dabei, reicht „Selbst eintragen“ mit Name, Datum, Strecke und Ort. Gespeichert wird erst mit „Speichern“.

## Anmeldemails übernehmen

- **Am Computer:** Text der Bestätigungsmail kopieren (Strg+A, Strg+C) und in Pacemate einfach Strg+V drücken.
- **Android (installierte App):** In der Mail-App Text markieren → „Teilen“ → „Pacemate“.
- **iPhone:** Text kopieren, dann in Pacemate „+ Lauf“ → „Bestätigungsmail einfügen“ → „Aus Zwischenablage einfügen“.

Pacemate erkennt Lauf, Datum, Startnummer und Strecke und zeigt alles vor dem Speichern zur Kontrolle an.

## Zugang und Daten

Pacemate ist für einen kleinen Kreis gedacht. Vor der App steht eine **Login-Seite**; Konten werden vorab angelegt (E-Mail und Startpasswort), eine freie Registrierung gibt es nicht. Beim ersten Anmelden legt jede Person ein eigenes Passwort fest, später lässt es sich unter ⚙ Optionen → Konto → „Passwort ändern“ wechseln.

Die Daten liegen in einer Supabase-Datenbank (Region Frankfurt) und sind auf allen Geräten gleich. Jede Person sieht nur ihre eigenen Läufe; das regelt die Datenbank selbst über Row Level Security. Wer Pacemate vorher ohne Konto genutzt hat, kann die Läufe vom Gerät beim ersten Anmelden ins Konto übernehmen. Offline zeigt die App den zuletzt geladenen Stand.

## Freunde

Unter ⚙ Optionen → **Freunde** lässt sich ein Freund über seine E-Mail-Adresse suchen und anfragen. Sobald die Anfrage angenommen ist, seht ihr gegenseitig, bei welchen anstehenden Läufen ihr angemeldet seid (Name, Datum, Strecke, Ort, Website), sonst nichts. Ist ein Freund beim gleichen Lauf angemeldet wie du, zeigt Pacemate beim Öffnen einen Hinweis, und der Lauf bekommt in der Liste „Auch dabei: …“. Freundschaften lassen sich dort auch wieder entfernen.

Über ⚙ Optionen → „Daten sichern“ lässt sich zusätzlich eine Sicherungsdatei speichern und wieder laden.

## Aufbau

| Datei | Zweck |
|---|---|
| `index.html` | Die App (aus der Quelle gebaut, PWA-Tags eingefügt) |
| `manifest.webmanifest` | App-Name, Farben, Icons für die Installation |
| `sw.js` | Service Worker für Offline-Betrieb und Updates |
| `pwa.js` | Service-Worker-Registrierung und Datensicherung |
| `cloud.js` | Konto und Speicherung in Supabase |
| `friends.js` | Freunde: verbinden, gemeinsame Läufe, Hinweis |
| `supabase/migrations/` | Datenbank-Änderungen (Tabellen, Rechte) |
| `supabase.js` | Supabase-Bibliothek (supabase-js, MIT-Lizenz) |
| `icons/` | App-Icons |

Die Quelle wird außerhalb dieses Repositories gepflegt; dieses Repository enthält den veröffentlichten Stand und wird bei jeder Änderung neu gebaut.
