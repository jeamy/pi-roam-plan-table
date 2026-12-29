# Plan Table

Mehrere Agenten entwickeln gemeinsam einen Plan, reihum an einem Tisch. Vorbild ist Tisch A („taking turns“) des
codemode-forum in phi-spaces, ohne Abstimmungen und ohne zweiten Tisch.

![Plan Table 0.3 im Stil Flight Plan: angenommene Version 4, Anweisungen für die nächste Runde, Agentenkarten, Versionsverlauf, Speicherformular und Plandiagramm](docs/images/plan-table-03-board.png)

*Demo von Plan Table 0.3, auf Englisch mit Testagenten und gekürztem Plan nachgestellt.*

## Installieren

In Pi Roam auf der Seite „Plugins“ › „Add plugin“, oder im Terminal:

```sh
pi-roam plugin install git:github.com/jeamy/pi-roam-plan-table
```

Mit `@v0.7.5` am Ende bleibt es bei dieser Version. Der Server-Teil eines Plugins läuft mit Zugriff auf alle Daten des
eigenen Pi: nur installieren, wem man vertraut.

Wähle oben den Tafelstil: Pi-Standard, Neon oder Flight Plan (inspiriert von [Kurowire](https://github.com/pasevin/kurowire)). Vor dem Start verschiebst du das Modell einer Karte mit −1 und +1 in der Zugreihenfolge.

<details>
<summary>Screenshot: Planungsrunde im Stil Neon einrichten</summary>

![Startansicht in Neon: Planungsauftrag, Rundenzahl und Karten zum Auswählen, Hinzufügen, Entfernen und Verschieben der Agenten](docs/images/plan-table-03-setup.png)

</details>

## Ablauf

1. Agent 1 schlägt Version 1 vor.
2. Agent 2 übernimmt sie, prüft sie und arbeitet seine Korrekturen selbst ein.
3. Agent 3 prüft das Ergebnis, auch ob die Korrekturen der Runde zusammenpassen, und korrigiert ebenfalls.
4. Danach ist wieder Agent 1 dran.

Der Tisch endet, wenn ein Mensch eine Version annimmt (jederzeit möglich), oder hält an, wenn die Runden aufgebraucht
sind (Vorgabe 3; eine Runde ist ein Zug jedes Agenten). Dann lässt er sich für weitere Runden fortsetzen. Zwei bis sechs
Agenten, jeder mit eigenem Modell.

- **Drucken / PDF speichern:** öffnet den Druckdialog für die Tafel in einem hellen Seitenlayout. Mit **Als PDF speichern** erhältst du Status und Planansicht mit Diagramm zuerst, danach Agentenkarten, Auftrag und Zugverlauf mit durchsuchbarem Text. Die PDF enthält die vollständige ausgewählte gespeicherte Planversion, keinen Vergleich und keinen ungesicherten Entwurf. Das separate Live-Transkript bleibt draußen.
- **Screenshot speichern:** lädt die gesamte scrollbare Tafel im aktuellen Stil herunter: kurze Tafeln als hochauflösendes PNG, lange als ZIP mit nummerierten, leicht überlappenden PNGs. Klappe gewünschte Details vorher auf. Die Pi-Seitenleiste bleibt draußen; das Bild wird nicht hochgeladen.
- **Weiter für:** optional weitere Anweisungen eingeben und erst dann die nächsten Runden starten. Das geht vor und nach der Annahme. Der erste neue Zug erhält die Anweisungen bereits.
- **Das Live-Board:** Agentenkarten zeigen, wer arbeitet oder wartet. Die Sitzungen sind direkt erreichbar, und die Zugübersicht öffnet die Version jedes Zugs, der den Plan geändert hat.
- **Der Plan als Grafik:** die Agenten halten unter dem Titel ein Mermaid-Diagramm der Phasen, Schritte und
  Abhängigkeiten aktuell. Es gehört zum Text des Plans und wird mitkopiert.
- **Dem Tisch etwas sagen:** gilt ab dem nächsten Zug für alle und geht den Agenten vor.
- **Anhalten, Weiter, Nochmal versuchen, Agent überspringen:** für einen Zug, der hängt oder scheitert.
- **Vorschlag:** an jedem Absatz und am Diagramm; die Agenten bekommen das Zitat mit und nennen unter „Befunde“, was sie
  daraus gemacht haben.
- **Bearbeiten:** du schreibst selbst die nächste Version, aber nur, solange kein Agent arbeitet. Öffnest du eine ältere
  Version, holst du sie damit zurück. Jeder Agent sieht bei seinem nächsten Zug, was du geändert hast.
- **Kosten:** je Zug und für den Tisch, nach den Listenpreisen der Anbieter; mit einem Abo rechnet es sich anders.
- **Anderes Modell:** für den Agenten, dessen Zug angehalten oder gescheitert ist; er macht mit neuer Sitzung weiter.
- **Sichern unter…:** schreibt die gezeigte Version als Markdown-Datei auf den Rechner der Agenten, von deren Ordner aus
  (`docs/plan.md`), ab `~/` oder mit vollem Pfad; in einem Ordner heißt die Datei nach dem Plan. Dafür braucht man das
  Recht, diesen Rechner zu benutzen.
- **„Sichere ihn in docs/xyz“:** Steht das im Auftrag oder sagst du es dem Tisch, wird der Plan beim Annehmen dort
  gesichert. Die Seite zeigt den Pfad vorher, und du kannst ihn zurücknehmen. Eine fremde Datei wird nie ungefragt ersetzt.
- **Änderungen zeigen:** der Unterschied einer Version zur vorigen.
- Findet ein Agent nichts zu ändern, bleibt die Version, und der nächste ist dran.

Die Agenten sollen nur lesen und planen. Das ist eine Anweisung an sie, keine Sperre: Ihre Sitzungen haben dieselben
Werkzeuge wie jede andere.

## Anlegen

1. Im Projekt oder in einer Sitzung **+ Neu → Plan Table** wählen.
2. Eintragen, was geplant werden soll, mit Zielen, Grenzen und den Dateien, die die Agenten dazu lesen sollen.
3. Über **Agent hinzufügen** oder Entfernen ein Team aus zwei bis sechs Karten zusammenstellen. Das Modell pro Karte oder für alle auf einmal wählen.
4. Runden festlegen und **Starten** drücken. Die erste Karte entwirft, die folgenden prüfen und überarbeiten reihum.

Die Kartenoberfläche ist von [Kurowire](https://github.com/pasevin/kurowire) inspiriert, benötigt es aber nicht. Die feste
Zugfolge und menschliche Freigabe bleiben. Vorhandene Pläne bleiben erhalten; die Plugin-ID bleibt `w1.plan-table`.

Ein Agent legt einen Tisch mit
`w1__plan_table__table__make({ name, brief, models, rounds? })` an und liest ihn mit `w1__plan_table__table__read`;
annehmen kann nur ein Mensch, der Agent bekommt dann eine Nachricht.

> **Tipp: Frag deinen Agenten.** Eine Einstellungsdatei gibt es nicht: Auftrag, Modelle, Agenten und Runden wählt man beim
> Start. Das kann auch ein Agent übernehmen, zum Beispiel: *„Erstelle einen Plan Table für den Umzug unseres Shops mit drei
> verschiedenen Modellen und zwei Runden. Zeig mir vorher den Auftrag.“* Er erklärt dir auch die Möglichkeiten.

## Technik

- Jeder Agent hat eine eigene Sitzung. Die Sitzungen eines Tischs liegen zusammen in einem Ort „Plan Table: …“ neben der
  Sitzung oder im Projekt des Tischs. Wird der Tisch gelöscht, bleiben sie; den Ort archiviert man von Hand.
- Ein Tisch in einer Sitzung lässt seine Agenten in deren Ordner arbeiten, sonst gelten die Vorgaben des Projekts.
- `rules.ts` entscheidet alles ohne Ein- und Ausgabe, `drive.ts` gibt die Züge, `store.ts` hält Zustand und Versionen.
  Ein Neustart von Pi setzt den laufenden Zug fort.

## Prüfen

`npm run check`, `npm test`, `npm run test:page`, mit Pis eigenem Node (ab 26.15): Das ältere des Systems startet die
Sitzungen der Tests nicht.
