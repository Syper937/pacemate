# Pacemate – persönlicher Laufplaner

Pacemate plant Läufe vom 5-km-Lauf bis zum Marathon: Termine, Strecke mit Karte und Höhenprofil (GPX), Anmeldung, Startunterlagen, Ergebnisse und die eigene Entwicklung.

**App öffnen:** https://syper937.github.io/pacemate/

## Auf den Homebildschirm legen

- **iPhone/iPad (Safari):** Seite öffnen → Teilen-Symbol → „Zum Home-Bildschirm“.
- **Android (Chrome):** Seite öffnen → Menü ⋮ → „App installieren“ bzw. „Zum Startbildschirm hinzufügen“.

Danach startet Pacemate wie eine eigene App im Vollbild und funktioniert auch offline.

## Anmeldemails übernehmen

- **Am Computer:** Text der Bestätigungsmail kopieren (Strg+A, Strg+C) und in Pacemate einfach Strg+V drücken.
- **Android (installierte App):** In der Mail-App Text markieren → „Teilen“ → „Pacemate“.
- **iPhone:** Text kopieren, dann in Pacemate „Bestätigungsmail einfügen“ → „Aus Zwischenablage einfügen“.

Pacemate erkennt Lauf, Datum, Startnummer und Strecke und zeigt alles vor dem Speichern zur Kontrolle an.

## Daten und Konto

Ohne Anmeldung werden alle Läufe, Notizen und Einstellungen **nur lokal im Browser des Geräts** gespeichert (localStorage).

Mit einem **Konto** (⚙ Optionen → Konto, E-Mail und Passwort) liegen die Daten in einer Supabase-Datenbank (Region Frankfurt) und sind auf allen Geräten gleich. Jede Person sieht nur ihre eigenen Läufe; das regelt die Datenbank selbst über Row Level Security. Beim ersten Anmelden bietet Pacemate an, die Läufe vom Gerät ins Konto zu übernehmen. Offline zeigt die App den zuletzt geladenen Stand.

Über ⚙ Optionen → „Daten sichern“ lässt sich zusätzlich eine Sicherungsdatei speichern und wieder laden.

## Aufbau

| Datei | Zweck |
|---|---|
| `index.html` | Die App (aus der Quelle gebaut, PWA-Tags eingefügt) |
| `manifest.webmanifest` | App-Name, Farben, Icons für die Installation |
| `sw.js` | Service Worker für Offline-Betrieb und Updates |
| `pwa.js` | Service-Worker-Registrierung und Datensicherung |
| `cloud.js` | Konto und Speicherung in Supabase |
| `supabase.js` | Supabase-Bibliothek (supabase-js, MIT-Lizenz) |
| `icons/` | App-Icons |

Die Quelle wird außerhalb dieses Repositories gepflegt; dieses Repository enthält den veröffentlichten Stand und wird bei jeder Änderung neu gebaut.
