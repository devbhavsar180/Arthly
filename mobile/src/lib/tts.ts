/**
 * Safe on-device Text-to-Speech helper using native expo-speech.
 * Zero external APIs. Gracefully no-ops if running on an older binary without expo-speech.
 */
import * as Speech from "expo-speech";

const LANG_LOCALE_MAP: Record<string, string> = {
  en: "en-IN",
  gu: "gu-IN",
  hi: "hi-IN",
};

function cleanForSpeech(text: string): string {
  return (text || "")
    .replace(/₹/g, "rupees ")
    .replace(/[•*_`#>]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function stopSpeaking(): Promise<void> {
  try {
    await Speech.stop();
  } catch {
    // ignore on unsupported environments
  }
}

export async function speakText(
  text: string,
  language: string = "en",
  callbacks?: {
    onStart?: () => void;
    onDone?: () => void;
    onError?: () => void;
  }
): Promise<boolean> {
  const spoken = cleanForSpeech(text);
  if (!spoken) {
    callbacks?.onDone?.();
    return false;
  }

  // Always stop any previous playback so responses never overlap
  await stopSpeaking();

  const preferredLocale = LANG_LOCALE_MAP[language] || "en-IN";
  let chosenLanguage = preferredLocale;

  try {
    const voices = await Speech.getAvailableVoicesAsync();
    if (voices && voices.length > 0) {
      const exact = voices.find(
        (v) => v.language?.toLowerCase() === preferredLocale.toLowerCase()
      );
      const prefix = voices.find((v) =>
        v.language?.toLowerCase().startsWith(language.toLowerCase())
      );
      if (exact?.language) {
        chosenLanguage = exact.language;
      } else if (prefix?.language) {
        chosenLanguage = prefix.language;
      } else if (language === "en") {
        const enVoice = voices.find((v) =>
          v.language?.toLowerCase().startsWith("en")
        );
        if (enVoice?.language) chosenLanguage = enVoice.language;
      }
    }
  } catch {
    // fallback to preferredLocale directly
  }

  try {
    callbacks?.onStart?.();
    Speech.speak(spoken, {
      language: chosenLanguage,
      rate: 0.96,
      pitch: 1.0,
      onDone: () => callbacks?.onDone?.(),
      onStopped: () => callbacks?.onDone?.(),
      onError: () => callbacks?.onError?.(),
    });
    return true;
  } catch {
    callbacks?.onError?.();
    return false;
  }
}
