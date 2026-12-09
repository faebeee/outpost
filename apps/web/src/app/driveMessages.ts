import { defineMessages } from "./i18n";

/** The screen shown while the storage drive is missing (DriveGate). */
export const driveMessages = defineMessages({
  en: {
    driveTitle: "Storage drive",
    driveMissingTitle: "The storage drive is not there",
    driveMissing: "Maps, books and shared files are on the drive *{name}*. Plug it in: Outpost continues by itself.",
    driveMissingAdmin: "On the Pi it is mounted at `{folder}`. If it is plugged in, check its cable and power; a drive that doesn't come back can be checked with `lsblk` on the Pi.",
    driveRestartingTitle: "The drive is back",
    driveRestarting: "Outpost is restarting to use it; this page continues by itself.",
    driveStartTitle: "The drive is back",
    driveStart: "Run `./start.sh` on the Pi to use it again.",
    driveUnnamed: "USB drive",
  },
  de: {
    driveTitle: "Speicherlaufwerk",
    driveMissingTitle: "Das Speicherlaufwerk fehlt",
    driveMissing: "Karten, Bücher und geteilte Dateien liegen auf dem Laufwerk *{name}*. Schließ es an: Outpost macht von selbst weiter.",
    driveMissingAdmin: "Auf dem Pi wird es unter `{folder}` eingebunden. Ist es angeschlossen, prüf Kabel und Stromversorgung; ein Laufwerk, das nicht zurückkommt, lässt sich auf dem Pi mit `lsblk` prüfen.",
    driveRestartingTitle: "Das Laufwerk ist wieder da",
    driveRestarting: "Outpost startet neu, um es zu verwenden; diese Seite macht von selbst weiter.",
    driveStartTitle: "Das Laufwerk ist wieder da",
    driveStart: "Führe `./start.sh` auf dem Pi aus, um es wieder zu verwenden.",
    driveUnnamed: "USB-Laufwerk",
  },
  fr: {
    driveTitle: "Disque de stockage",
    driveMissingTitle: "Le disque de stockage est absent",
    driveMissing: "Cartes, livres et fichiers partagés sont sur le disque *{name}*. Branchez-le : Outpost reprend tout seul.",
    driveMissingAdmin: "Sur le Pi, il est monté sur `{folder}`. S'il est branché, vérifiez son câble et son alimentation ; un disque qui ne revient pas se vérifie avec `lsblk` sur le Pi.",
    driveRestartingTitle: "Le disque est de retour",
    driveRestarting: "Outpost redémarre pour l'utiliser ; cette page reprend toute seule.",
    driveStartTitle: "Le disque est de retour",
    driveStart: "Lancez `./start.sh` sur le Pi pour l'utiliser de nouveau.",
    driveUnnamed: "Disque USB",
  },
  it: {
    driveTitle: "Disco di archiviazione",
    driveMissingTitle: "Il disco di archiviazione non c'è",
    driveMissing: "Mappe, libri e file condivisi sono sul disco *{name}*. Collegalo: Outpost riprende da solo.",
    driveMissingAdmin: "Sul Pi viene montato in `{folder}`. Se è collegato, controlla cavo e alimentazione; un disco che non torna si controlla con `lsblk` sul Pi.",
    driveRestartingTitle: "Il disco è tornato",
    driveRestarting: "Outpost si riavvia per usarlo; questa pagina riprende da sola.",
    driveStartTitle: "Il disco è tornato",
    driveStart: "Esegui `./start.sh` sul Pi per usarlo di nuovo.",
    driveUnnamed: "Disco USB",
  },
});
