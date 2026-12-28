import { RichSyncLine } from "./RichSyncLine";
import { TranslationStatus } from "./TranslationStatus";

export interface LyricsResponse {
  // Metadata
  commontrackId: number;
  title: string;
  artist: string;
  albumName: string;
  albumCoverLink?: string;
  musixmatchLink?: string;
  spotifyLink?: string;

  // Lyrics
  plainLyrics?: string;
  syncedLyrics?: RichSyncLine[] | string;

  // Status
  synced: boolean;
  richsynced: boolean;
  translationStatus: TranslationStatus[];
}
