import { RichSyncWord } from "./RichSyncWord";

export interface RichSyncLine {
  ts: number; // start time
  te: number; // end time
  x: string; // full text
  l: RichSyncWord[]; // word-level data
}
