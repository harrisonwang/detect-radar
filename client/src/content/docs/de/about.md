---
title: "Methodik: DNS-, WebRTC-, IPv6- & IP-Check erklärt"
h1: "So funktioniert DetectRadar"
description: "Transparente Methodik für öffentliche IP-Prüfung, Exit-IP-Bewertung, SS–D-Stufen, DNS-, WebRTC- und IPv6-Leak-Tests, Verbindungsmerkmale, CLI-Abfragen und Datenschutz."
canonical: "/de/about/"
locale: "de"
ogImage: "/og-about-en.png"
pageType: "article"
datePublished: "2026-12-14"
dateModified: "2026-12-30"
hasFaqs: true
---

DetectRadar prüft deine aktuelle Verbindung direkt im Browser — Exit-IP (Privatanschluss vs. Rechenzentrum), ASN und 30-Tage-ASN-Menschanteil, Zeitzone und Sprache, DNS-/WebRTC-/IPv6-Leaks, Verbindungsmerkmale und Browser-Konsistenz — und ermöglicht unter [IP-Prüfung](/de/ip/) zudem die kostenlose Online-Abfrage beliebiger öffentlicher IPv4-/IPv6-Adressen. Vertiefende Anleitungen (auf Englisch) findest du in den [Anleitungen](/en/guides/), die macOS-Menüleisten-App unter [DetectRadarBar (EN)](/en/macos/), einbettbare Live-SVG-Karten unter [Besucher-IP-Karte](/en/card/) und die Read-Only-API samt CLI und AI-Agent-Anbindung unter [Offene API & CLI](/en/developers/).

## Was geprüft wird

- **Exit-IP, Native-/Broadcast-Herkunft & Netztyp**: Ermittelt Standort, ISP/Organisation und ASN (bei Dual-Stack inklusive IPv4- und IPv6-Exit sowie `IPv4 bevorzugt` / `IPv6 bevorzugt`), unterscheidet Privat-/Mobilfunk-ISPs, Cloud-/Hosting-Netze und Apples offizielles **iCloud Private Relay** (als eigenständiger Typ `Datenschutz-Relay`: im Streng-Modus mittlerer gelber Ring, im Alltagsmodus blauer Hinweis ohne Abwertung, ausgenommen von Proxy-/VPN-Rotwarnungen und niedrigem ASN-Menschanteil) und gleicht den IP-Block mit den offiziellen `delegated`-Registern der fünf RIRs (ARIN, RIPE NCC, APNIC, LACNIC, AFRINIC) ab, um **Native IP**, **Broadcast-IP**, **Global Edge** (Anycast ausgenommen) oder **Herkunft offen** anzuzeigen (im Streng-Modus deckelt eine Broadcast-IP als äußerer Hinweis die Stufe bei `S`, ohne auf `B`/`C`/`D` abzuwerten; im Alltagsmodus ausgenommen). Zeigt zudem den Cloudflare-Radar-30-Tage-ASN-Menschanteil (netzweiter HTTP-Kontext, kein Einzel-IP-Score), öffentliche Sperrlisten und Tor-Exit-Listen. DetectRadar führt niemals aktive Portscans durch.
- **[IP-Prüfung](/de/ip/)**: Kostenlose Online-Prüfseite für deinen aktuellen Exit sowie beliebige öffentliche IPv4-/IPv6-Adressen (teilbar über `/de/ip/?q=<ip>`): kombiniert öffentliche RIR-, Routing- und Geodaten mit Live-DNSBL- und Tor-Prüfungen für Netzklasse, RIR-Herkunft (`native` / `broadcast` / `leased` / `anycast`), Routing-Präfix, Standort, 30-Tage-ASN-Menschanteil und Reputationsstatus.
- **Verbindungsmerkmale**: Vergleicht die HTTP-RTT im selben Zeitfenster mit der serverseitig gemessenen TCP-RTT (RTT-Delta) und liest die Peer-TCP-MSS über Nur-Lese-Kernelabfragen (`NETLINK_SOCK_DIAG`), um die geschätzte Pfad-MTU (`MSS+40` für IPv4, `MSS+60` für IPv6) zu berechnen. Die Ausgabe ist nicht gegenseitig ausschließend (`Unauffällig`, `Verdacht VPN`, `Verdacht Proxy`, `Nicht bestimmbar`; bei beiden positiven Signalen `Proxy / VPN` auf dem äußeren Hinweisring). Im Streng-Modus deckeln positive Hinweise oder fehlende RTT-Daten die Stufe bei `S` (ohne Abwertung auf `B`/`C`/`D`); `SS` erfordert unauffällige Verbindungsmerkmale. Im Alltagsmodus ausgenommen.
- **[Split-Routing-Test](/de/split-routing-test/)**: Spezialseite, auf der dein Browser 34 öffentliche Echo-Endpunkte parallel direkt abfragt, Cloudflare-`WARP`-Exits kennzeichnet, per HTTP/3-Zweitprüfung am Proxy vorbeilaufende Seiten (`Proxy umgangen`) aufdeckt, eindeutige Exits offline über `POST /api/v1/split/exits` auflöst (max. 8 IPs, rein lokale Datenbanken, null Speicherung), ein überschneidungsfreies Exit-Diagramm mit Latenz sowie lokalem Vorher/Nachher-Vergleich zeichnet und optional Browser-vs.-Terminal-Abgleich samt **`+AI & Region`** (AI-Erreichbarkeit und Google-/Apple-/Cloudflare-Regionsabgleich) bietet.
- **Zeitzone & Sprache**: Vergleicht Browser-Zeitzone und bevorzugte Sprache mit der Region der Exit-IP. Hardware-Angaben (CPU-Kerne, RAM, Touch) dienen nur zur Anzeige.
- **Netzwerk-Leaks**: Prüft, ob DNS-Anfragen, WebRTC-ICE-Kandidaten oder IPv6-Verkehr am aktuellen Exit vorbeilaufen.
- **Browser-Umgebung**: Prüft, ob native Canvas- oder Audio-APIs überschrieben wirken, ob `navigator.webdriver` gesetzt ist und ob der WebGL-GPU-Renderer zum angegebenen Betriebssystem passt.
- **SS–D-Bewertung & Streng vs. Alltag**: Die Startseite bewertet von `SS` bis `D` (oder `?` bei unvollständigen Daten) über ein 4-Quadranten-Radar mit 3 Ringen — ohne intransparente 0–100-Gewichtung. Der Streng-Modus prüft zusätzlich Exit-Typ, niedrigen ASN-Menschanteil (`< 10%` im Rechenzentrum), Zeitzone, Sprache, API-Hooks und Verbindungsmerkmale; nur hier ist `SS` erreichbar. Der Alltagsmodus fokussiert auf Leaks, Sperrlisten, Proxy-/Tor-Flags und GPU-/WebDriver-Konflikte (Rechenzentrum-Exits nur als Hinweis, Obergrenze `S`).

<h2 id="dns">DNS-Leak-Test</h2>

Der [DNS Leak Test](/de/dns-leak-test/) erzeugt bei jedem Lauf frische zufällige Subdomains, um lokale DNS-Caches zu umgehen und die tatsächlich an unserem autoritativen Nameserver ankommenden rekursiven Resolver zu beobachten.

- **Leak erkannt**: Lokale ISP-DNS-Resolver aus einer anderen Region als deine Exit-IP, lokale ISP-Resolver auf einem anderen ASN neben einem Rechenzentrum-/Proxy-Exit oder ein per EDNS0 Client Subnet (ECS, RFC 7871) mitgesendetes öffentliches Präfix deines lokalen ISPs.
- **Kein Leak**: Direkte ISP-Verbindung derselben Region sowie öffentliche DNS-Resolver (Cloudflare, Google, Quad9, OpenDNS, NextDNS, Control D, AdGuard, Mullvad DNS usw.) und Rechenzentrum-Resolver ohne abweichendes lokales ISP-ECS-Präfix.
- **Kein DNS-Ergebnis / Unklar**: Wenn Inhaltsblocker oder Timeouts Abfragen verhindern bzw. Exit-/Resolver-Daten unvollständig sind.

<h2 id="webrtc">WebRTC-Leak-Test</h2>

Der [WebRTC Leak Test](/de/webrtc-leak-test/) sammelt Browser-ICE-Kandidaten über unseren selbst betriebenen Same-Domain-STUN-Server (`stun:detectradar.com:3478`) und vergleicht öffentliche Adressen mit deiner aktuellen Exit-IP, ohne Kandidaten-IPs zu speichern.

- **Leak erkannt**: Öffentliche ICE-Kandidaten aus anderer Region, anderem ISP oder am Proxy-/Rechenzentrum-Exit vorbei (sowie Reverse-Split, wenn die Seite direkt geht, WebRTC aber über Proxy/Rechenzentrum austritt).
- **Kein Leak**: Übereinstimmende öffentliche IP, Dual-Stack IPv4/IPv6 beim selben ISP, gleiches `/64`-IPv6-Präfix, geteilte CGNAT-Exits beim selben ISP, reine LAN-/mDNS-(*.local)-Adressen oder deaktiviertes WebRTC.
- **Unklar**: Öffentliche Kandidaten gesehen, aber Exit-IP konnte nicht abgerufen werden.

<h2 id="ipv6">IPv6-Leak-Test</h2>

Der [IPv6 Leak Test](/de/ipv6-leak-test/) und die Startseite prüfen dedizierte reine IPv4- (`4.detectradar.com`) und IPv6-Endpunkte (`6.detectradar.com`) parallel — völlig unabhängig von WebRTC.

- **Leak erkannt**: IPv6 geht direkt über einen Fremdregion-ISP oder umgeht einen IPv4-Proxy/Rechenzentrum-Exit über den lokalen ISP.
- **Kein Leak**: Nur IPv4, nur IPv6, direktes Dual-Stack in derselben Region oder Rechenzentrum-/WARP-Split-Routing.
- **Unklar**: Weder IPv4 noch IPv6 erreichbar oder nicht klassifizierbarer IPv6-Netztyp.

<h2 id="boundaries">Grenzen & Datenschutz</h2>

- **Grenzen & Datenschutz**: Offene APIs sowie Browser-Umgebungs-, Verbindungs- und Leak-Tests prüfen ausschließlich deine aktuelle Verbindung; beliebige öffentliche IPv4-/IPv6-Adressen lassen sich direkt im Browser auf der [IP-Prüfung](/de/ip/)-Seite nachschlagen (nur öffentliche Adressen).
- „Keine Auffälligkeiten“ bedeutet lediglich, dass in diesem Lauf keine Widersprüche oder Leaks gemessen wurden — keine Garantie gegenüber fremden Risiko- oder Anti-Bot-Systemen.
- Canvas-Ausgaben werden lokal im Browser in einen nicht umkehrbaren Hash umgewandelt (keine Rohpixel übertragen). Teilen-Karten und Textberichte werden lokal erzeugt und maskieren vollständige IP-Adressen automatisch. Details in [Datenschutz](/en/privacy/) und [Nutzungsbedingungen](/en/terms/).

<h2 id="sources">Datenquellen & Open Source</h2>

- **Standort & ASN**: Öffentliche 5-RIR-Registerdaten, Routing- und Geodaten sowie Apples offizielle iCloud-Private-Relay- und Cloudflares WARP-Bereiche.
- **Reputation**: Öffentliche DNSBLs (Spamhaus, SpamCop, Barracuda, DroneBL) sowie die offizielle Tor-Exit-Liste.
- **ASN-Menschanteil**: Cloudflare Radar 30-Tage-ASN-HTTP-Menschanteil (24 Std. zwischengespeichert).
- **Open Source**: Kostenlos, ohne Anmeldung, MIT-lizenziert auf <a href="https://github.com/harrisonwang/detect-radar" target="_blank" rel="noopener noreferrer">GitHub</a>.

<h2 id="cli">CLI & Terminal-Abgleich</h2>

```bash
curl -sSL "https://detectradar.com/?lang=de"
curl -sSL "https://4.detectradar.com/?lang=de"
curl -sSL "https://6.detectradar.com/?lang=de"
# Maskierte Forum-Karte (Markdown oder BBCode)
curl -sSL "https://detectradar.com/?lang=de&format=md"
```

Für strukturiertes JSON der aktuellen Verbindung steht `/api/v1/ip?lang=de` (`Cache-Control: no-store`, kanonisches `usage_type` inkl. `residential` | `hosting` | `cellular` | `business` | `education` | `government` | `traveler` | `unknown`, plus `access_type`, `side_tags`, `privacy` und `ip_origin`) zur Verfügung; beliebige öffentliche IPv4-/IPv6-Adressen lassen sich im Browser auf [IP-Prüfung](/de/ip/) prüfen. Mit **Terminal prüfen** auf der [Startseite](/de/) oder **Terminal & KI prüfen** im [Split-Routing-Test](/de/split-routing-test/) lässt sich ein 15-Minuten-Einmalcode für `curl -sS https://detectradar.com/c/<code>` (bzw. `curl -fsSL https://detectradar.com/c/<code>.sh | sh` unter macOS/Linux und `powershell -c "irm https://detectradar.com/c/<code>.ps1|iex"` unter Windows für `+AI & Region`) erzeugen, um Browser- und Terminal-Exit direkt abzugleichen.
