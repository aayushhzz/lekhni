// K14 §3. Stops a spoken reply the moment the shopkeeper starts typing or dictating into the composer
// (Wispr Flow, the phone keyboard, an IME). Only events the user produces count (isTrusted). Our own writes never stop speech.
// Pure: the caller passes in the stop action.
export const COMPOSER_ID = "typebox";
export const DICTATION_EVENTS = ["beforeinput", "input", "compositionstart"] as const;

export interface ComposerEvent {
  type: string;
  isTrusted: boolean;
  targetId: string | null;
}

export function isDictationEvent(e: ComposerEvent, composerId: string = COMPOSER_ID): boolean {
  return e.isTrusted === true
    && e.targetId === composerId
    && (DICTATION_EVENTS as readonly string[]).includes(e.type);
}

/** The document listener for the composer's dictation events. `stop` runs once per qualifying event. */
export function dictationStopHandler(stop: () => void): (e: Event) => void {
  return (e) => {
    const target = e.target as { id?: string } | null;
    if (isDictationEvent({ type: e.type, isTrusted: e.isTrusted, targetId: target?.id ?? null })) stop();
  };
}
