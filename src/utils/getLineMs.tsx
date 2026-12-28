import { RichSyncLine } from "../types/RichSyncLine";
import { SubtitleLine } from "../types/SubtitleLine";

export const getLineMs = (line: RichSyncLine | SubtitleLine): number => {
  return "ts" in line ? line.ts * 1000 : line.time.total * 1000;
};
