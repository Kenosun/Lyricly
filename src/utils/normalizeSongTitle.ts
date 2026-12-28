const BRACKET_PAIRS: ReadonlyArray<[string, string]> = [
  ["(", ")"],
  ["[", "]"],
  ["【", "】"],
  ["「", "」"],
  ["『", "』"],
];

const NOISE_WORDS =
  /\b(?:official|music|performance\s+(?:ver\.?|version)|performance|video|audio|visualizer|hd|hq|4k|feat|featuring|ft|m\s*\/\s*v|mv|lyrics|explicit|clean)\b/gi;

const EDITION_PATTERN =
  /\b(?:remix|remaster(?:ed)?(?:\s*\d{2,4})?|live(?:\s+(?:at|in|from)\b.*)?|acoustic|unplugged|radio\s*edit|extended(?:\s+mix)?|club\s*mix|dub\s*mix|vip(?:\s*mix)?|instrumental|karaoke|sped\s*up|nightcore|slowed(?:\s*(?:and|&|\+)\s*reverb)?|reverb|demo|deluxe|version|ver\.?|edit|mix)\b/i;

// const TRAILING_JUNK = /\s*\|\s*(?:official|mv|audio|lyrics|ver\.?.*)$/i;
const TRAILING_JUNK = /\s*\|.*$/s;

export interface NormalizeOptions {
  aggressive?: boolean;
  preserveEdition?: boolean;
}

function extractBracketSegments(
  input: string,
): Array<{ type: "text" | "bracket"; value: string }> {
  const openToClose = new Map(BRACKET_PAIRS);
  const closeToOpen = new Map<string, string>(
    BRACKET_PAIRS.map(([open, close]): [string, string] => [close, open]),
  );
  const segments: Array<{ type: "text" | "bracket"; value: string }> = [];

  let depth = 0;
  let activeOpen: string | null = null;
  let buf = "";

  for (const ch of input) {
    if (depth === 0 && openToClose.has(ch)) {
      if (buf.trim()) segments.push({ type: "text", value: buf });
      buf = "";
      depth = 1;
      activeOpen = ch;
    } else if (depth > 0) {
      if (ch === activeOpen) {
        depth++;
        buf += ch;
      } else if (activeOpen && closeToOpen.get(ch) === activeOpen) {
        depth--;
        if (depth === 0) {
          segments.push({ type: "bracket", value: buf });
          buf = "";
          activeOpen = null;
        } else {
          buf += ch;
        }
      } else {
        buf += ch;
      }
    } else {
      buf += ch;
    }
  }

  if (buf) {
    segments.push({
      type: "text",
      value: activeOpen ? `${activeOpen}${buf}` : buf,
    });
  }

  return segments;
}

function cleanTokens(input: string): string {
  return input
    .replace(/['"]/g, "")
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeSongTitle(
  rawTitle: string,
  options: NormalizeOptions = {},
): string {
  const { aggressive = true, preserveEdition = true } = options;

  let title = rawTitle.normalize("NFKC").toLowerCase();
  title = title
    .replace(/[–—−~〜]/g, " ")
    .replace(/ - /g, " ")
    .replace(/[’‘ʼ`]/g, "'")
    .replace(TRAILING_JUNK, "");

  const segments = extractBracketSegments(title);
  const parts: string[] = [];

  for (const segment of segments) {
    if (segment.type === "text") {
      let text = segment.value.replace(/\s+x\s+/gi, " ");
      if (aggressive) {
        text = text.replace(NOISE_WORDS, " ");
      }
      const cleaned = cleanTokens(text);
      if (cleaned) parts.push(cleaned);
    } else {
      const inner = segment.value.replace(/\s+x\s+/gi, " ").trim();
      const isEdition = EDITION_PATTERN.test(inner);
      const isPureNoise = !isEdition && NOISE_WORDS.test(inner);
      NOISE_WORDS.lastIndex = 0;

      if (preserveEdition && isEdition) {
        const withoutFeat = inner.replace(
          /\b(?:feat\.?|featuring|ft\.?)\b.*$/i,
          "",
        );
        const cleaned = cleanTokens(withoutFeat.replace(NOISE_WORDS, " "));
        NOISE_WORDS.lastIndex = 0;
        if (cleaned) parts.push(cleaned);
      } else if (!preserveEdition && !isPureNoise) {
        const cleaned = cleanTokens(inner);
        if (cleaned) parts.push(cleaned);
      }
    }
  }

  return parts.join(" ").replace(/\s+/g, " ").trim();
}
