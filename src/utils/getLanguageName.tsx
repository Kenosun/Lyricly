export function getLanguageName(code: string, locale: string = "en"): string {
  try {
    if (code === "rk" || code === "rj") return "Romanized";
    const displayNames = new Intl.DisplayNames([locale], { type: "language" });
    return displayNames.of(code) || code.toUpperCase();
  } catch (e) {
    return code.toUpperCase(); // fallback if the code is invalid
  }
}
