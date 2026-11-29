// K06 §5. Voice reply text, keyed by language. Same key set in all three languages (tested). No forbidden words (K05 §6).
import type { Lang } from "../engine/types";

export type VoiceKey =
  | "offline_type"
  | "say_again"
  | "type_instead"
  | "cap_switched"
  | "model_loading"
  | "listening"
  | "mic_closed"
  | "mic_denied";

export const VOICE_REPLIES: Record<Lang, Record<VoiceKey, string>> = {
  en: {
    offline_type: "No internet. Please type it.",
    say_again: "I didn't hear anything. Please say it again.",
    type_instead: "Voice isn't available here. Please type it.",
    cap_switched: "Today's cloud speech limit is used up, so the phone's speech is being used.",
    model_loading: "Loading the voice model on this phone…",
    listening: "Listening. Pause to send, or press the mic to stop.",
    mic_closed: "Mic is off.",
    mic_denied: "Microphone permission is needed. Please type it.",
  },
  hinglish: {
    offline_type: "Internet nahi hai — type karein",
    say_again: "Phir se boliye",
    type_instead: "Awaaz yahan nahi chal rahi — type karein",
    cap_switched: "Aaj ki cloud speech limit khatam, isliye phone ki awaaz pehchaan use ho rahi hai.",
    model_loading: "Awaaz ka model is phone par load ho raha hai…",
    listening: "Sun raha hoon. Rukiye to bhej dunga, ya mic dabakar band karein.",
    mic_closed: "Mic band hai.",
    mic_denied: "Mic ki ijazat chahiye — type karein",
  },
  hi: {
    offline_type: "इंटरनेट नहीं है — टाइप करें",
    say_again: "फिर से बोलिए",
    type_instead: "आवाज़ यहाँ नहीं चल रही — टाइप करें",
    cap_switched: "आज की क्लाउड स्पीच सीमा पूरी हो गई, इसलिए फ़ोन की आवाज़ पहचान इस्तेमाल हो रही है।",
    model_loading: "आवाज़ का मॉडल इस फ़ोन पर लोड हो रहा है…",
    listening: "सुन रहा हूँ। रुकिए तो भेज दूँगा, या माइक दबाकर बंद करें।",
    mic_closed: "माइक बंद है।",
    mic_denied: "माइक की अनुमति चाहिए — टाइप करें",
  },
};

export function voiceReply(lang: Lang, key: VoiceKey): string {
  return VOICE_REPLIES[lang][key];
}
