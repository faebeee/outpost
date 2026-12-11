import { IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { LANGUAGE_CODE } from '../infrastructure/catalog';
// The translate domain's contract: the languages that can be downloaded
// (Firefox's Bergamot models, one per direction to and from English) and the
// translation of a text on the Pi.

/** Longest text one request may translate (characters). */
export const MAX_TEXT = 5000;

/** A language of the catalog, or one installed here. */
export class TranslateLanguage {
  /** ISO 639-1, with a script where needed: "de", "zh-Hans" */
  code!: string;
  /** installed: both directions there; partial: one of them; downloading/queued: being installed; failed: the last try failed; missing: not downloaded */
  state!: 'installed' | 'partial' | 'downloading' | 'queued' | 'failed' | 'missing';
  /** it can be translated into English now */
  toEnglish!: boolean;
  /** English can be translated into it now */
  fromEnglish!: boolean;
  /** bytes of both directions, from the catalog (null: not in it) */
  size!: number | null;
  /** bytes on disk now */
  installedBytes!: number;
  /** bytes downloaded so far, while downloading */
  downloadedBytes!: number | null;
  /** why the last download failed */
  error!: string | null;
  /** the catalog offers it (false: installed, but no longer in the catalog or the catalog is unknown) */
  offered!: boolean;
  /** the catalog has newer models for it than those installed (download it again) */
  update!: boolean;
}

export class TranslateLanguages {
  /** every language: installed ones first, then those offered */
  languages!: TranslateLanguage[];
  /** the language every translation goes through when there is no direct model */
  pivot!: string;
  /** when the catalog was last read (ISO), null: never */
  catalogUpdatedAt!: string | null;
  /** why the catalog could not be read the last time */
  catalogError!: string | null;
  /** bytes free where the models go, null: unknown */
  free!: number | null;
  /** the engine's files are part of this installation */
  engine!: boolean;
}

export class TranslateRequest {
  /** the text's language: ISO 639-1, with a script where needed ("zh-Hans") */
  @IsString()
  @Matches(LANGUAGE_CODE)
  from!: string;
  /** the language to translate into */
  @IsString()
  @Matches(LANGUAGE_CODE)
  to!: string;
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_TEXT)
  text!: string;
}

export class TranslateResult {
  text!: string;
  from!: string;
  to!: string;
  /** the language it went through (English), null: a direct model */
  via!: string | null;
  /** how long it took on the Pi, in milliseconds */
  ms!: number;
}
