import { TranslationLine } from "./TranslationLine";

export interface TranslationResponse {
  lines: TranslationLine[];
  lang: String;
}
