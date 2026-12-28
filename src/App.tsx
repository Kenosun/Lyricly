import "./App.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { RichSyncLine } from "./types/RichSyncLine";
import { LyricsResponse } from "./types/LyricsResponse";
import { Media } from "./types/Media";
import { SubtitleLine } from "./types/SubtitleLine";
import { TranslationStatus } from "./types/TranslationStatus";
import { formatLyrics } from "./utils/formatLyrics";
import { updateDiscordRPC } from "./utils/updateDiscordRPC";
import { getColor } from "colorthief";
import { Maximize, Minimize, Languages } from "lucide-react";
import { getLineMs } from "./utils/getLineMs";
import { TranslationResponse } from "./types/TranslationResponse";
import { synchronizeTranslation } from "./utils/synchronizeTranslation";
import { getLanguageName } from "./utils/getLanguageName";
import { normalizeSongTitle } from "./utils/normalizeSongTitle";

function App() {
  // Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
  const window = useMemo(() => getCurrentWindow(), []);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [media, setMedia] = useState<Media | null>(null);
  const [thumbnailUrl, setThumbnailUrl] = useState<string | null>(null);
  const [lyricsResult, setLyricsResult] = useState<LyricsResponse | null>(null);
  const [originalSyncedLyrics, setOriginalSyncedLyrics] = useState<
    (RichSyncLine | SubtitleLine)[]
  >([]);
  const [syncedLyrics, setSyncedLyrics] = useState<
    (RichSyncLine | SubtitleLine)[]
  >([]);

  const [loading, setLoading] = useState<boolean>(false);
  const [currentPosition, setCurrentPosition] = useState<number>(0);
  const [precisePosition, setPrecisePosition] = useState(0);

  const [translationStatuses, setTranslationStatuses] = useState<
    TranslationStatus[]
  >([]);
  const [activeLanguage, setActiveLanguage] = useState<string | null>(null);
  const [preferredLanguage, setPreferredLanguage] = useState<string | null>(
    () => localStorage.getItem("preferredTranslationLanguage"),
  );
  const [isDropdownOpen, setIsDropdownOpen] = useState<boolean>(false);
  const [translatedLines, setTranslatedLines] = useState<any[]>([]);

  const activeLineRef = useRef<HTMLDivElement>(null);
  const lyricsContainerRef = useRef<HTMLDivElement>(null);
  const prevActiveLineRef = useRef<number>(-1);
  const prevPositionRef = useRef<number>(0);
  const preferredLanguageRef = useRef(preferredLanguage);
  const translationRequestRef = useRef(0);

  // Find active line using binary search
  const activeLineIndex = useMemo(() => {
    let low = 0;
    let high = syncedLyrics.length - 1;

    while (low <= high) {
      const mid = Math.floor((low + high) / 2);
      const start = getLineMs(syncedLyrics[mid]);
      const nextLine = syncedLyrics[mid + 1];
      const end = nextLine ? getLineMs(nextLine) : Infinity;

      if (precisePosition >= start && precisePosition < end) {
        return mid;
      } else if (precisePosition < start) {
        high = mid - 1;
      } else {
        low = mid + 1;
      }
    }
    return -1;
  }, [syncedLyrics, precisePosition]);

  // Map original lyrics to translations
  const translationMap = useMemo(() => {
    const map = new Map<string, string>();
    if (!translatedLines || translatedLines.length === 0) return map;

    translatedLines.forEach((line) => {
      if (line.matched_line && line.description) {
        map.set(line.matched_line.trim().toLowerCase(), line.description);
      }
    });
    return map;
  }, [translatedLines]);

  // Sort the available translation languages alphabetically
  const sortedTranslationStatuses = useMemo(() => {
    return [...translationStatuses].sort((a, b) => {
      const nameA = getLanguageName(a.to);
      const nameB = getLanguageName(b.to);
      return nameA.localeCompare(nameB);
    });
  }, [translationStatuses]);

  const toggleFullscreen = async () => {
    const state = await window.isFullscreen();
    await window.setFullscreen(!state);
    setIsFullscreen(!state);
  };

  const handleImageLoad = async (e: React.SyntheticEvent<HTMLImageElement>) => {
    const result = await getColor(e.currentTarget);
    if (!result) return;

    const { h, s } = result.hsl();
    const docStyle = document.documentElement.style;
    docStyle.setProperty("--bg", `hsl(${h}, ${s}%, 25%)`);
    docStyle.setProperty("--text-primary", `hsl(${h}, ${s}%, 90%)`);
    docStyle.setProperty("--text-secondary", `hsl(${h}, ${s}%, 70%)`);
    docStyle.setProperty("--text-muted", `hsl(${h}, ${s}%, 65%)`);
    docStyle.setProperty("--accent", `hsl(${h}, ${s}%, 90%)`);
  };

  const processSyncedLyrics = (result: LyricsResponse) => {
    if (!result?.synced) return [];

    let parsedLyrics =
      typeof result.syncedLyrics === "string"
        ? JSON.parse(result.syncedLyrics)
        : result.syncedLyrics;

    let processedLyrics: (RichSyncLine | SubtitleLine)[] = [];

    // add an empty line on gaps > 5 seconds
    if (result.richsynced) {
      const THRESHOLD_MS = 5000; // 5 seconds in milliseconds

      for (let i = 0; i < parsedLyrics.length; i++) {
        const currentLine = parsedLyrics[i];

        if (i > 0) {
          const prevLine = parsedLyrics[i - 1];
          const prevEnd =
            "te" in prevLine ? prevLine.te * 1000 : getLineMs(prevLine);
          const currentStart = getLineMs(currentLine);

          // if the gap is larger than the threshold, add an empty line
          if (currentStart - prevEnd > THRESHOLD_MS) {
            processedLyrics.push({
              ts: prevEnd / 1000 + 2,
              te: currentStart / 1000,
              text: "",
              time: { total: prevEnd / 1000 },
            } as any);
          }
        }
        processedLyrics.push(currentLine);
      }
    } else {
      processedLyrics = parsedLyrics;
    }
    return processedLyrics;
  };

  const handleLanguageSelect = async (lang: string | null) => {
    if (!media) return;
    setIsDropdownOpen(false);
    preferredLanguageRef.current = lang;
    setPreferredLanguage(lang);
    const requestId = ++translationRequestRef.current;

    if (lang === null) {
      setActiveLanguage(null);
      setTranslatedLines([]);
      setSyncedLyrics(originalSyncedLyrics);
      setLoading(false);
      return;
    }

    setLoading(true);
    setActiveLanguage(null);
    setTranslatedLines([]);
    setSyncedLyrics(originalSyncedLyrics);
    try {
      const result = await invoke<TranslationResponse>(
        "fetch_lyrics_translation",
        {
          commontrackId: lyricsResult?.commontrackId,
          language: lang,
        },
      );
      if (requestId !== translationRequestRef.current) return;

      if (result.lines?.length) {
        setTranslatedLines(result.lines);
        setActiveLanguage(lang);
      }
    } catch (err) {
      console.error(`Failed to execute language shift:`, err);
    } finally {
      if (requestId === translationRequestRef.current) {
        setLoading(false);
      }
    }
  };

  // Save preferred language in localStorage
  useEffect(() => {
    if (preferredLanguage) {
      localStorage.setItem("preferredTranslationLanguage", preferredLanguage);
    } else {
      localStorage.removeItem("preferredTranslationLanguage");
    }
  }, [preferredLanguage]);

  // Tauri event listeners setup
  useEffect(() => {
    let active = true;
    const unlistenCleanups: (() => void)[] = [];

    async function setupListeners() {
      try {
        // trigger backend loops
        invoke("fetch_media_loop").catch(console.error);
        invoke("fetch_position_loop").catch(console.error);

        // listen for the events the loops will emit
        const unlistenMedia = await listen<Media>("update_media", (event) => {
          if (!active) return;
          setMedia((prev) => {
            const sameMedia =
              prev?.title === event.payload.title &&
              prev?.artist === event.payload.artist &&
              prev?.album === event.payload.album;
            if (sameMedia && prev?.duration === event.payload.duration) {
              return prev;
            }
            return event.payload;
          });
        });
        unlistenCleanups.push(unlistenMedia);

        const unlistenPosition = await listen<number>(
          "update_position",
          (event) => {
            if (!active) return;
            setCurrentPosition(event.payload);
          },
        );
        unlistenCleanups.push(unlistenPosition);
      } catch (err) {
        console.error("Failed to setup Tauri event listeners:", err);
      }
    }

    setupListeners();

    return () => {
      active = false;
      unlistenCleanups.forEach((cleanup) => cleanup());
    };
  }, []);

  // Handle lyrics loading & parsing on media changes
  useEffect(() => {
    // ignore flag for async race conditions
    let active = true;
    const requestId = ++translationRequestRef.current;

    // reset everything
    setLoading(true);
    setLyricsResult(null);
    setOriginalSyncedLyrics([]);
    setSyncedLyrics([]);
    setTranslationStatuses([]);
    setActiveLanguage(null);
    setTranslatedLines([]);
    prevActiveLineRef.current = -1;
    lyricsContainerRef.current?.scrollTo({ top: 0, behavior: "smooth" });

    if (!media) {
      setCurrentPosition(0);
      setThumbnailUrl(null);
      setLoading(false);
      return;
    }

    const fixedArtist = media.artist
      .normalize("NFKC")
      .replace(/\s+/g, " ")
      .trim();
    const escapedArtist = fixedArtist.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const titleWithoutArtist = media.title.normalize("NFKC").replace(
      new RegExp(
        `^${escapedArtist}(?=$|\\s|[-:|–—])\\s*(?:[-:|–—]\\s*)?`,
        "i",
      ),
      "",
    );
    const normalizeOptions = [
      { aggressive: true, preserveEdition: true },
      { aggressive: false, preserveEdition: true },
      { aggressive: true, preserveEdition: false },
      { aggressive: false, preserveEdition: false },
    ];
    const normalizedTitles = [
      ...new Set(
        normalizeOptions
          .map((options) => normalizeSongTitle(titleWithoutArtist, options))
          .filter(Boolean),
      ),
    ];
    const englishOnly = (value: string) =>
      value.replace(/[^a-z0-9\s]/gi, " ").replace(/\s+/g, " ").trim();
    const englishOnlyArtist = englishOnly(fixedArtist);
    const englishOnlyTitles = [
      ...new Set(
        normalizedTitles
          .map(englishOnly)
          .filter((title) => title && !normalizedTitles.includes(title)),
      ),
    ];
    const expectedTitles = new Set(
      [...normalizedTitles, ...englishOnlyTitles].map((title) =>
        normalizeSongTitle(title, {
          aggressive: true,
          preserveEdition: false,
        }),
      ),
    );

    setCurrentPosition(media.position);

    // update thumbnail
    let url: string | null = null;
    if (media.thumbnail && media.thumbnail.length > 0) {
      const byteArray = new Uint8Array(media.thumbnail);
      const blob = new Blob([byteArray], { type: "image/jpeg" });
      url = URL.createObjectURL(blob);
      setThumbnailUrl(url);
    } else {
      setThumbnailUrl(null);
    }

    // fetch lyrics
    const fetchLyrics = async () => {
      try {
        const searches = [
          { artist: media.artist, title: media.title },
          ...normalizedTitles.map((title) => ({ artist: fixedArtist, title })),
          ...normalizedTitles.map((title) => ({ artist: "", title })),
          ...englishOnlyTitles
            .filter(() => englishOnlyArtist)
            .map((title) => ({ artist: englishOnlyArtist, title })),
          ...englishOnlyTitles.map((title) => ({ artist: "", title })),
        ];
        const searched = new Set<string>();
        let result: LyricsResponse | null = null;

        for (const search of searches) {
          const key = `${search.artist}\0${search.title}`;
          if (searched.has(key)) continue;
          searched.add(key);

          console.log("[lyrics] searching:", {
            ...search,
            duration: media.duration,
          });

          const candidate = await invoke<LyricsResponse | null>("fetch_lyrics", {
            ...search,
            duration: media.duration,
          });

          if (!active || requestId !== translationRequestRef.current) return;
          if (!candidate) continue;

          const candidateTitle = normalizeSongTitle(candidate.title, {
            aggressive: true,
            preserveEdition: false,
          });
          if (!expectedTitles.has(candidateTitle)) {
            console.warn("[lyrics] ignoring unmatched track:", candidate.title);
            continue;
          }

          result = candidate;
          break;
        }

        if (!result) {
          setLyricsResult(null);
          return;
        }

        const processed = processSyncedLyrics(result);

        setLyricsResult(result);
        setSyncedLyrics(processed);
        setOriginalSyncedLyrics(processed);
        const availableTranslations = result.translationStatus.filter(
          (status) => status.perc > 0,
        );
        setTranslationStatuses(availableTranslations);

        const language = preferredLanguageRef.current;
        if (
          language &&
          availableTranslations.some((status) => status.to === language)
        ) {
          try {
            const translation = await invoke<TranslationResponse>(
              "fetch_lyrics_translation",
              {
                commontrackId: result.commontrackId,
                language,
              },
            );
            if (!active || requestId !== translationRequestRef.current) return;
            if (translation.lines?.length) {
              setTranslatedLines(translation.lines);
              setActiveLanguage(language);
            }
          } catch (err) {
            console.error("Failed to fetch saved lyrics translation:", err);
          }
        }
      } catch (err) {
        console.error("Lyrics fetch failed:", err);
        if (active) setLyricsResult(null);
      } finally {
        if (active && requestId === translationRequestRef.current) {
          setLoading(false);
        }
      }
    };

    fetchLyrics();

    return () => {
      active = false;
      if (url) {
        URL.revokeObjectURL(url);
      }
    };
  }, [media?.title, media?.artist, media?.thumbnail, media?.duration]);

  // Track position frame updates
  useEffect(() => {
    if (!lyricsResult || currentPosition === -1) return;

    // detect manual user skips or large jumps backwards
    if (prevPositionRef.current - currentPosition > 2000) {
      lyricsContainerRef.current?.scrollTo({ top: 0, behavior: "smooth" });
    }
    prevPositionRef.current = currentPosition;

    let frameId: number;
    const startTime = performance.now();
    const offset = currentPosition;

    const sync = () => {
      setPrecisePosition(offset + (performance.now() - startTime));
      frameId = requestAnimationFrame(sync);
    };

    if (lyricsResult.synced) {
      // only run while the music is actually playing
      frameId = requestAnimationFrame(sync);
    } else {
      setPrecisePosition(currentPosition);
    }

    return () => {
      if (frameId !== null) {
        cancelAnimationFrame(frameId);
      }
    };
  }, [currentPosition, lyricsResult?.synced]);

  // Handle scrolling
  useEffect(() => {
    if (!lyricsContainerRef.current) return;

    // handle active line highlighting
    if (
      activeLineIndex !== -1 &&
      activeLineIndex !== prevActiveLineRef.current
    ) {
      prevActiveLineRef.current = activeLineIndex;
      activeLineRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
      return;
    }

    // handle intro/track looping
    if (
      activeLineIndex === -1 &&
      precisePosition < 1000 &&
      prevActiveLineRef.current !== -1
    ) {
      prevActiveLineRef.current = -1;
      lyricsContainerRef.current.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    // handle song end
    if (syncedLyrics.length > 0) {
      const lastLine = syncedLyrics[syncedLyrics.length - 1];
      const trackEndMs =
        "te" in lastLine && typeof lastLine.te === "number"
          ? lastLine.te * 1000
          : media?.duration || 0;

      if (
        precisePosition >= trackEndMs &&
        trackEndMs > 0 &&
        prevActiveLineRef.current !== -2
      ) {
        prevActiveLineRef.current = -2;
        lyricsContainerRef.current.scrollTo({ top: 0, behavior: "smooth" });
      }
    }
  }, [activeLineIndex, precisePosition, syncedLyrics, media?.duration]);

  // Update Discord RPC
  useEffect(() => {
    if (currentPosition === -1 || !media || !lyricsResult) {
      invoke("clear_discord_rpc").catch(console.error);
      return;
    }
    updateDiscordRPC(lyricsResult, media, currentPosition);
  }, [currentPosition, media?.title, lyricsResult]);

  if (!media) return <main className="empty-state">Nothing is playing.</main>;

  return (
    <main
      onDoubleClick={(e) => {
        if (e.target === e.currentTarget) {
          toggleFullscreen();
        }
      }}
    >
      <div className="top-controls">
        {translationStatuses.length > 0 && (
          <div className="translation-selector">
            <button
              className="translation-btn"
              onClick={() => setIsDropdownOpen(!isDropdownOpen)}
              title="Translations Status"
            >
              <Languages size={18} />
              <span>
                {activeLanguage ? getLanguageName(activeLanguage) : "Original"}
              </span>
            </button>

            {isDropdownOpen && (
              <div className="translation-dropdown">
                <div
                  className={`dropdown-item ${!preferredLanguage ? "active" : ""}`}
                  onClick={() => handleLanguageSelect(null)}
                >
                  Original Lyrics
                </div>
                {sortedTranslationStatuses.map((status) => (
                  <div
                    key={status.to}
                    className={`dropdown-item ${preferredLanguage === status.to ? "active" : ""}`}
                    onClick={() => handleLanguageSelect(status.to)}
                  >
                    <span className="lang-code">
                      {getLanguageName(status.to)}
                    </span>
                    <span className="lang-perc">
                      ({Math.round(status.perc * 100)}%)
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <button className="fullscreen-btn" onClick={toggleFullscreen}>
        {isFullscreen ? <Minimize size={18} /> : <Maximize size={18} />}
      </button>

      <section className="album-section">
        {media.thumbnail && thumbnailUrl !== null && (
          <img
            className="album-thumbnail"
            src={thumbnailUrl}
            alt="thumbnail"
            onLoad={handleImageLoad}
          />
        )}
        <div>
          <div className="title">{media.title}</div>
          <div className="artist">{media.artist}</div>
          <div className="album-name">{media.album}</div>
          {lyricsResult?.richsynced && <p className="richsynced">Richsynced</p>}
        </div>
      </section>

      <div
        ref={lyricsContainerRef}
        className="lyrics-wrapper"
        key={`${media?.title}-${media?.artist}-${media?.album}`}
      >
        {loading ? (
          <div className="loading">
            <div className="spinner" />
          </div>
        ) : lyricsResult?.synced ? (
          <div className="synced-lyrics">
            {syncedLyrics.map((line, index) => {
              const isActive = activeLineIndex === index;
              const lineKey =
                "ts" in line ? line.ts : line.time.total * 1000 + index;
              const rawText =
                "text" in line ? line.text : (line as any).x || "";
              const lyricText = rawText.trim() === "" ? "♪" : rawText;
              const lineTranslation = translationMap.get(
                lyricText.trim().toLowerCase(),
              );

              return (
                <div
                  key={lineKey}
                  ref={isActive ? activeLineRef : null}
                  className={`line ${isActive ? "active" : ""}`}
                >
                  {lyricsResult.richsynced && "l" in line ? (
                    // richsynced lyrics: word-by-word highlight
                    (() => {
                      let wordsToRender: any[] = [];

                      if (lineTranslation) {
                        wordsToRender = synchronizeTranslation(
                          line.l,
                          lineTranslation,
                        );
                      } else {
                        // fallback to original layout if no translation exists
                        wordsToRender = line.l;
                      }

                      const totalWords = wordsToRender.length;

                      const renderWord = (word: any, wIdx: number) => {
                        const wordStart = (line.ts + word.o) * 1000;
                        const nextWord = wordsToRender[wIdx + 1];
                        const wordEnd = nextWord
                          ? (line.ts + nextWord.o) * 1000
                          : line.te * 1000;
                        const isWordActive =
                          precisePosition >= wordStart &&
                          precisePosition < wordEnd;

                        let progress = 0;
                        if (precisePosition >= wordEnd) {
                          progress = 1;
                        } else if (isWordActive) {
                          progress = Math.min(
                            1,
                            (precisePosition - wordStart) /
                              (wordEnd - wordStart),
                          );
                        }

                        return (
                          <span
                            key={wIdx}
                            className={`karaoke-word ${isWordActive ? "active-word" : ""}`}
                            style={
                              { "--progress": progress } as React.CSSProperties
                            }
                          >
                            {word.c}&nbsp;
                          </span>
                        );
                      };

                      // if the lyric line has 3 words or fewer, render them normally without nesting
                      if (totalWords <= 3) {
                        return wordsToRender.map((word, wIdx) =>
                          renderWord(word, wIdx),
                        );
                      }

                      // split array into primary segment and final 3 elements
                      const leadingWords = wordsToRender.slice(
                        0,
                        totalWords - 3,
                      );
                      const trailingWords = wordsToRender.slice(totalWords - 3);

                      return (
                        <>
                          {leadingWords.map((word, wIdx) =>
                            renderWord(word, wIdx),
                          )}
                          <span
                            style={{
                              display: "inline-block",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {trailingWords.map((word, wIdx) =>
                              renderWord(word, totalWords - 3 + wIdx),
                            )}
                          </span>
                        </>
                      );
                    })()
                  ) : (
                    // subtitle lyrics: display whole line
                    <span>
                      {lineTranslation
                        ? formatLyrics(lineTranslation)
                        : formatLyrics(lyricText)}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        ) : lyricsResult?.plainLyrics ? (
          <div className="plain-lyrics">
            <pre>{lyricsResult.plainLyrics}</pre>
          </div>
        ) : (
          <div className="no-lyrics">
            <p>No lyrics found.</p>
          </div>
        )}
      </div>
    </main>
  );
}
export default App;
