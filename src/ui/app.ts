// K08 + K14. Voice-first conversational khata & GST-ready billing UI.
// Editorial Counter design system, live Voice Orb with automatic TTS speech synthesis,
// 1-step onboarding with CSV/JSON inventory upload, contextual confirmation controls, and responsive split workspace.
import { formatINR } from "../domain/money";
import { accountantSummaryForScreen, detectScreenQuestionTarget } from "./accountantSummary";
import { buildMessage } from "../share/messages";
import { shareText } from "../share/textShare";
import { addCustomerOutcome, daysSinceLastPayment, khataFilter, phoneOf, removePhoneFromRecords, renameOutcome, runningBalances, savePhoneOutcome, upsertRecord, statementLines, withLedgerVisit, type KhataChip } from "./customerRules";
import { NoticeQueue, INFO_FADE_MS, type NoticeType } from "./notices";
import { pendingExpired, similarItemNames } from "./pendingActions";
import { billActionGroups } from "./billActions";
import type { Actor } from "../auth/writes";
import { whatsAppLink } from "../share/whatsapp";
import { resolveItemTax, suggestTaxRate } from "../tax/suggest";
import type { Customer, Item, Lang, Session, TaxStatus } from "../engine/types";
import { appendEntry, balance, cancelBill, LedgerError, reverseEntry } from "../ledger/ledger";
import { checkBill, checkBillNumbers, checkBills, checkLedger, checkSingleShop } from "../ledger/invariants";
import type { Bill, StoredEntry } from "../ledger/types";
import { askAssistant, generateSuggestions } from "../ai/assistant";
import { buildScreenContext } from "../ai/context";
import { advise, type Advice } from "../advisor/advise";
import { recordOutcome } from "../advisor/memory";
import { ask } from "../ask/ask";
import { ollamaClient } from "../model/client";
import { addCommitment, commitmentsOf, setCommitmentStatus } from "../problems/commitments";
import { problemListHtml } from "../problems/render";
import { runBarCommand, runBarCommandAsync, isBarShortcut, type BarResult } from "./agentBar";
import {
  advisorCardHtml, cashRadarHtml, computeIntel, ensureAdvisorMemory, matchVoiceIntel, type IntelSnapshot,
  prepareReminderDraft, presetSwitcherHtml, recordReminderEvent, reminderDraftModalHtml, type ReminderDraft,
} from "./intelligence";
import { BUSINESS_PRESETS } from "./presets";
import { autoCloseSaved, collectionsCardHtml, prepareCollectionItem, shareCollectionReminder, shareNotice } from "./collectionsCard";
import { aiInterpreterFromEnv } from "../intent/ai";
import { ollamaTransport } from "../intent/ollama";
import { replyCardHtml, spokenReply } from "./replyCard";
import { clarifyText, entryCardHtml, isNo, parseEntry, proposalCard, type EntryProposal } from "./voiceEntry";
import { isApproval } from "../engine/approval";

// The local model for the bar. Built only from a VITE_ variable: no hosted key ever reaches the browser bundle.
// Off unless VITE_LEKHNI_INTERPRETER=ollama is set at build or dev time.
const BAR_AI = aiInterpreterFromEnv(
  { LEKHNI_INTERPRETER: import.meta.env.VITE_LEKHNI_INTERPRETER },
  undefined,
  ollamaTransport({ model: import.meta.env.VITE_LEKHNI_OLLAMA_MODEL }),
);
import type { AiConfig, AiSuggestion } from "../ai/types";
import { DEFAULT_EDGE_TTS_URL, DEFAULT_VOICE_ID, NeuralTtsEngine, type TtsConfig, type TtsState } from "../voice/tts";
import { DICTATION_EVENTS, dictationStopHandler } from "../voice/dictation";
import { shouldCaptureIdleKey, WisprDetector } from "../voice/wispr";
import { ListenController } from "../voice/listenController";
import { hasSpeechEnergy, LocalStt, LocalWhisperProvider, browserLoader } from "../voice/localStt";
import { micSupported, openMic, type MicCapture } from "../voice/mic";
import { encodeWav, STT_RATE } from "../voice/wav";
import { VoiceInput } from "../voice/service";
import { openLocalStore, startSyncHook, type SyncHook } from "../sync/hook";
import { httpTransport, type SyncConfig } from "../sync/httpTransport";
import type { OwnerStatus } from "../sync/status";
import { backupDue } from "../sync/backup";
import { mergeSaved, pulledSnapshot, stateRecords } from "../sync/restore";
import type { SyncState } from "../sync/engine";
import { syncChipText } from "./syncChip";
import { DailyCostCap } from "../voice/cap";
import { voiceReply } from "../voice/replies";
import { buildDemoSaved } from "./demoData";
import { label, type LabelKey } from "./labels";
import { hapticTick } from "./feedback";
import { activeBrowseTab, BROWSE_TABS, MAX_GHOST_CHIPS, orbPhase, type BrowseTab } from "./stage";
import { matchRemindPhrase, pulseFor, pulseHtml } from "./commandCenter";
import { buildBriefing, renderBriefing } from "../briefing/briefing";
import { briefingDue, markBriefingShown } from "../briefing/delivery";
import { createVoiceSession, transitionSession, type VoiceSessionEvent, type VoiceSessionState } from "../voice/session";
import { qrSvg } from "../billing/qr";
import { isValidUpiId, upiPayLink } from "../billing/upi";
import devanagariFontUrl from "../pdf/fonts/NotoSansDevanagari_400Regular.ttf?url";
import {
  billDocumentFor, billText, ctxAt, daySummary, dayKeyOf, hasTaxNotSet, loadSaved, newId, owedRows,
  parseRupeesToPaise, parseTaxPercent, regimeOf,
  saveState, startSession, type BusinessType, type Profile, type Saved,
} from "./state";
import { DEFAULT_BUSINESS_TYPE, PRESET_CHOICES, starterItemsFor } from "../onboarding/presetChoice";
import { itemsFromImport, parseImportFile, type ImportPreview } from "./inventory";
import { analyzeAsCa, buildCaSnapshot, chatWithCaAgent, type CaChatTurn } from "../advisor/caAgent";
import { caDashboardHtml } from "./caDashboard";
import { buildCaExportPack } from "../export/caPack";
import { buildPurchaseBill, isValidGstin, type PurchaseCategory } from "../purchases/purchases";
import { checkCreditLimit, computeCustomerAging } from "../ledger/creditLimit";
import { buildStatementDocument } from "../pdf/statementPdf";
import {
  parseBankCsv, parseUpiText, reconcileTransactions, speakableReconciliationBrief,
  type ParsedBankTxn, type ReconciliationSummary,
} from "../reconcile/reconcile";
import {
  processInboxMessage, speakableInboxBrief, summarizeInboxBatch,
  type InboxChannel, type InboxItem, type RawInboxMessage,
} from "../inbox/inbox";
import { buildFollowupPlan, speakableFollowupPlan } from "../collections/followupAgent";

type View =
  | { name: "home" } | { name: "talk" } | { name: "khata" } | { name: "customer"; id: string }
  | { name: "bills" } | { name: "bill"; id: string } | { name: "setup" } | { name: "today" } | { name: "ca" };

interface Line { who: "you" | "app"; text: string; time: string }
interface SetupRow { name: string; unit: string; price: string; tax: string; hsn: string; confirmSuggestion?: boolean }
interface SetupDraft {
  shopName: string; address: string; phone: string; taxStatus: TaxStatus;
  gstin: string; stateCode: string; upiId: string; prefix: string;
}

interface Ui {
  view: View;
  lines: Line[];
  draft: string;
  query: string;
  newOpen: boolean;
  confirm: string | null;
  listening: boolean;
  speaking: boolean;
  ttsState: TtsState;
  voiceOut: boolean;
  theme: "light" | "dark" | null;
  notices: NoticeQueue;
  chip: KhataChip;
  renameOpen: boolean;
  dup: { existingId: string; name: string } | null;   // K17 §2.2: a name that already exists, until the user picks
  lang: Lang;
  setupRows: SetupRow[];
  setupDraft: SetupDraft;
  setupOptionalOpen: boolean;
  importPreview: (ImportPreview & { fileName: string; confirmTax: boolean }) | null; // K14 §2: nothing is added until confirmed
  transcriptOpen: boolean;
  suggestions: AiSuggestion[];
  aiThinking: boolean;
  aiConfig: AiConfig;
  ttsConfig: TtsConfig;
  onbStep: 1 | 2 | 3;
  onbPreset: BusinessType; // K27: the preset picked on onboarding step 1; saved with the shop on first save
  wisprAutoSend: boolean;
  barOpen: boolean; // the agent sheet, opened from the floating Lekhni circle (agentBar.ts)
  entry: EntryProposal | null; // K30: a voice entry waiting for haan or nahi
  typeOpen: boolean; // K26: the [⌨] text box on the Voice Stage (Home); the bar stays hidden until it is opened
  continuous: boolean; // K26 Setup: keep the mic open after a reply (K24 session setting)
  advisor: Advice | null;
  advisorLoading: boolean;
  advisorKey: string;
  payableFormOpen: boolean;
  activeDraft: ReminderDraft | null;
  caChat: CaChatTurn[];
  caChatBusy: boolean;
  caPurFormOpen: boolean;
  reconciliation: ReconciliationSummary | null;
  inboxItems: InboxItem[];
}

const INBOX_WORKER_URL = "https://lekhni-inbox.aayushacc5.workers.dev";
const UNITS = ["kg", "g", "l", "ml", "pc", "dozen", "packet", "quintal"];
const DRAFT_KEY = "lekhni.draft";
const VOICE_KEY = "lekhni.voiceOut";
const CONTINUOUS_KEY = "lekhni.continuous";
const THEME_KEY = "lekhni.theme";
const AI_CFG_KEY = "lekhni.aiConfig";
const TTS_CFG_KEY = "lekhni.ttsConfig";
const WISPR_KEY = "lekhni.wisprAutoSend";
const MONEY_KINDS = new Set<StoredEntry["kind"]>(["credit_sale", "cash_sale", "payment"]);

const QUICK_PROMPTS: Record<Lang, string[]> = {
  hi: ["पटेल कॉन्ट्रैक्टर्स को 5 पैकेट तार, 1200 रुपये, उधार", "पटेल कॉन्ट्रैक्टर्स ने 500 रुपये दिए", "आज का कुल कितना हुआ", "किसका कितना बाकी है"],
  hinglish: ["Patel Contractors ko 5 packet wire, 1200 rupaye, udhaar", "Patel Contractors ne 500 rupaye diye", "Aaj ka total kitna hua", "Kiska kitna baaki hai"],
  en: ["Patel Contractors ko 5 packet wire, 1200 rupaye, udhaar", "Patel Contractors ne 500 rupaye diye", "Aaj ka total kitna hua", "Kiska kitna baaki hai"],
};

// Crisp inline SVG icons (zero emoji clutter)
const ICO = {
  mic: `<svg class="svg-ico lg" viewBox="0 0 24 24"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0"/><line x1="12" y1="17" x2="12" y2="22"/><line x1="8" y1="22" x2="16" y2="22"/></svg>`,
  volOn: `<svg class="svg-ico" viewBox="0 0 24 24"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/></svg>`,
  volOff: `<svg class="svg-ico" viewBox="0 0 24 24"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>`,
  home: `<svg class="svg-ico" viewBox="0 0 24 24"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/></svg>`,
  khata: `<svg class="svg-ico" viewBox="0 0 24 24"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>`,
  bill: `<svg class="svg-ico" viewBox="0 0 24 24"><path d="M4 2v20l3-2 3 2 2-2 2 2 3-2 3 2V2H4z"/><line x1="8" y1="7" x2="16" y2="7"/><line x1="8" y1="11" x2="16" y2="11"/><line x1="8" y1="15" x2="12" y2="15"/></svg>`,
  chart: `<svg class="svg-ico" viewBox="0 0 24 24"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>`,
  ca: `<svg class="svg-ico" viewBox="0 0 24 24"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg>`,
  gear: `<svg class="svg-ico" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`,
  send: `<svg class="svg-ico" viewBox="0 0 24 24"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>`,
  back: `<svg class="svg-ico" viewBox="0 0 24 24"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>`,
  upload: `<svg class="svg-ico" viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>`,
  bolt: `<svg class="svg-ico" viewBox="0 0 24 24"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`,
  sun: `<svg class="svg-ico" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>`,
  moon: `<svg class="svg-ico" viewBox="0 0 24 24"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`,
  check: `<svg class="svg-ico" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>`,
  x: `<svg class="svg-ico" viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
};

function storage(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}

let saved: Saved = loadSaved(storage());

function readDraft(): string {
  try { return storage()?.getItem(DRAFT_KEY) ?? ""; } catch { return ""; }
}
function readContinuous(): boolean {
  try {
    return storage()?.getItem(CONTINUOUS_KEY) === "1"; // off by default: push-to-talk
  } catch {
    /* why: storage may be blocked; the default stays on for this visit */
    return true;
  }
}

function readVoiceOut(): boolean {
  try { return storage()?.getItem(VOICE_KEY) !== "0"; } catch { return true; }
}
function readTheme(): "light" | "dark" | null {
  try {
    const t = storage()?.getItem(THEME_KEY);
    return t === "light" || t === "dark" ? t : null;
  } catch { return null; }
}
function applyTheme(theme: "light" | "dark" | null): void {
  if (typeof document === "undefined") return;
  if (theme) document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
}

function draftFromSaved(): SetupDraft {
  const p = saved.profile;
  const sh = saved.session?.shop;
  return {
    shopName: p?.name ?? "",
    address: p?.address ?? "",
    phone: p?.phone ?? "",
    taxStatus: sh?.taxStatus ?? "unregistered",
    gstin: p?.gstin ?? "",
    stateCode: p?.stateCode ?? "",
    upiId: p?.upiId ?? "",
    prefix: sh?.prefix ?? "INV",
  };
}

function readAiConfig(): AiConfig {
  try {
    const raw = storage()?.getItem(AI_CFG_KEY);
    if (raw) return JSON.parse(raw) as AiConfig;
  } catch { /* why: stored JSON is unreadable, so the default setting applies */ }
  // 100% zero-key open-source local model (Ollama qwen3:4b-instruct) with instant offline fallback.
  return { provider: "ollama", model: "qwen3:4b-instruct", baseUrl: "http://127.0.0.1:11434" };
}
function readTtsConfig(): TtsConfig {
  try {
    const raw = storage()?.getItem(TTS_CFG_KEY);
    if (raw) return JSON.parse(raw) as TtsConfig;
  } catch { /* why: stored JSON is unreadable, so the default setting applies */ }
  return { mode: "edge-tts", serverUrl: DEFAULT_EDGE_TTS_URL, voiceId: DEFAULT_VOICE_ID };
}
function readWisprAutoSend(): boolean {
  try { return storage()?.getItem(WISPR_KEY) !== "0"; } catch { return true; }
}

const ui: Ui = {
  view: saved.session ? { name: "home" } : { name: "setup" },
  lines: [],
  draft: readDraft(),
  query: "",
  newOpen: false,
  confirm: null,
  listening: false,
  speaking: false,
  ttsState: "idle",
  voiceOut: readVoiceOut(),
  theme: readTheme(),
  notices: new NoticeQueue(),
  chip: "all",
  renameOpen: false,
  dup: null,
  lang: "hinglish",
  setupRows: [],
  setupDraft: draftFromSaved(),
  setupOptionalOpen: false,
  importPreview: null,
  transcriptOpen: false,
  suggestions: [],
  aiThinking: false,
  aiConfig: readAiConfig(),
  ttsConfig: readTtsConfig(),
  onbStep: 1,
  onbPreset: DEFAULT_BUSINESS_TYPE,
  wisprAutoSend: readWisprAutoSend(),
  barOpen: false,
  typeOpen: false,
  continuous: readContinuous(),
  advisor: null,
  advisorLoading: false,
  advisorKey: "",
  payableFormOpen: false,
  activeDraft: null,
  caChat: [],
  caChatBusy: false,
  caPurFormOpen: false,
  reconciliation: null,
  inboxItems: [],
  entry: null,
};

// K24: the voice session machine. The page reports what happened; the machine decides the phase the orb shows.
let voice: VoiceSessionState = createVoiceSession(ui.continuous);
function voiceDispatch(e: VoiceSessionEvent): void {
  const was = voice.phase;
  voice = transitionSession(voice, e, Date.now());
  if (voice.phase === "listening" && micRun === null) voice = { ...voice, phase: "off" };
  if (e.type === "tts_end" && was === "speaking" && !voice.continuous && micRun) endMic("idle");
}
/** The page's own return to listening after a reply that was silent or not spoken. */
function voiceBackToListening(): void {
  if (voice.phase === "understanding" || voice.phase === "asking" || voice.phase === "acting") {
    voice = { ...voice, phase: micRun ? "listening" : "off" };
  }
}
/** Stops speech and tells the machine the reply ended. Used by the orb tap, the stop pill and the voice toggle. */
function stopSpeech(): void {
  ttsEngine.stop();
  ui.speaking = false;
  ui.ttsState = "idle";
  voiceDispatch({ type: "tts_end" });
}

// K18 §7.8: the mic never stays open in a hidden page. The machine ends the session; the mic closes with it.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) return;
  voiceDispatch({ type: "page_hidden" });
  if (micRun) endMic("idle");
});

const ttsEngine = new NeuralTtsEngine(ui.ttsConfig);
const wispr = new WisprDetector({
  enabled: ui.wisprAutoSend,
  onAutoSubmit: (text) => runText(text),
});
let suggestSeq = 0;

applyTheme(ui.theme);

function persist(): void {
  saveState(storage(), saved);
  syncHook?.recordState(stateRecords(saved));
}

// ---------- sync (K09) ----------
const SYNC_KEY = "lekhni.sync";
let syncHook: SyncHook | null = null;
let syncStatus: OwnerStatus | null = null;
let storageKept = true;
const TONE: Record<OwnerStatus["tone"], string> = { ok: "zero", warn: "due", error: "due" };

/** shortcut: server address and token are set by hand in localStorage ("lekhni.sync" = {"url","token"}) until K10 pairs devices. */
function readSyncConfig(): SyncConfig | null {
  try {
    const v = JSON.parse(storage()?.getItem(SYNC_KEY) ?? "null") as Partial<SyncConfig> | null;
    return v && typeof v.url === "string" && typeof v.token === "string" ? { url: v.url, token: v.token } : null;
  } catch { return null; }
}

let syncRaw: Pick<SyncState, "status" | "pending"> | null = null;

/** K17 §3.3: "table/recordId" for every record the current ledger holds. Read at each sync, so a cleared ledger counts zero. */
function currentRecordKeys(): Set<string> {
  const keys = new Set(stateRecords(saved).map((r) => `${r.table}/${r.recordId}`));
  for (const e of saved.session?.ledger.entries ?? []) keys.add(`entries/${e.id}`);
  return keys;
}
function chipText(): string {
  return syncStatus && syncRaw ? syncChipText(currentLang(), syncRaw, syncStatus.text) : "";
}

function syncChipHtml(): string {
  const chip = `<span class="badge ${syncStatus ? TONE[syncStatus.tone] : "zero"}" id="sync-chip" role="status">${esc(chipText())}</span>`;
  // K09 §4: without persistent storage, the owner is warned and asked for a backup once a week.
  const due = !storageKept && backupDue(lastBackupMs(), Date.now());
  const warn = storageKept ? "" : ` <span class="badge due">${esc(L("storage_warn"))}</span>`;
  const prompt = due ? ` <button class="link-btn" type="button" data-act="backup">${esc(L("backup_due"))}</button>` : "";
  return `<span class="sync-line">${chip}${warn}${prompt}</span>`;
}

function paintSync(): void {
  const el = document.getElementById("sync-chip");
  if (!el || !syncStatus) return;
  el.textContent = chipText();
  el.className = `badge ${TONE[syncStatus.tone]}`;
}

async function bootSync(): Promise<void> {
  const cfg = readSyncConfig();
  syncHook = await startSyncHook({
    store: await openLocalStore(),
    transport: cfg ? httpTransport(cfg) : undefined,
    onStatus: (st, raw) => { syncStatus = st; syncRaw = raw; paintSync(); },
    isCurrent: (row) => currentRecordKeys().has(`${row.table}/${row.recordId}`),
  });
  // K09 §3, §6: a new device takes the shop's data from the server; a device with a session takes entries it lacks.
  const pulled = await syncHook.pull();
  if (pulled.length > 0) {
    const next = mergeSaved(saved, pulledSnapshot(pulled));
    if (next !== saved) {
      saved = next;
      if (saved.session) ui.view = { name: "home" };
      persist();
      render();
    }
  }
  syncHook.record(saved.session?.ledger.entries ?? []);
  syncHook.recordState(stateRecords(saved)); // a device saved before this sync existed sends its shop records once
  // K09 §4: ask the browser to keep this origin's storage. "false" means it may be evicted, so the owner is warned.
  try {
    const kept = await navigator.storage?.persist?.();
    if (kept === false) { storageKept = false; render(); }
  } catch { /* why: this browser has no speech API, so there is nothing to warn about */ }
}

const BACKUP_KEY = "lekhni.backupAt";
function lastBackupMs(): number | null {
  const raw = storage()?.getItem(BACKUP_KEY);
  const v = raw ? Number(raw) : NaN;
  return Number.isFinite(v) ? v : null;
}

/** K09 §4: the whole saved state as a JSON file the owner keeps. */
function downloadBackup(): void {
  const body = JSON.stringify({ app: "lekhni", version: 1, exportedAt: nowCtx().now, data: saved }, null, 2);
  const url = URL.createObjectURL(new Blob([body], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `lekhni-backup-${dayKeyOf(nowCtx())}.json`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  try { storage()?.setItem(BACKUP_KEY, String(Date.now())); } catch { /* why: storage may be blocked; the prompt then returns next visit */ }
  render();
}
function writeDraft(text: string): void {
  try { storage()?.setItem(DRAFT_KEY, text); } catch { /* why: storage may be blocked; the value stays in memory for this visit */ }
}

function currentLang(): Lang { return saved.session?.lang ?? ui.lang; }
function L(key: LabelKey): string { return label(currentLang(), key); }
function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
}
function money(p: number): string { return formatINR(p); }
function nowCtx() { return ctxAt(Date.now(), newId); }
function shortTime(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** The mic needs getUserMedia and AudioContext. Speech itself is the local model, not the browser's recogniser. */
function voiceSupported(): boolean {
  return typeof window !== "undefined" && micSupported();
}
function ttsSupported(): boolean {
  return typeof window !== "undefined";
}

/** Subtle synthesized tone for voice feedback (start listening / confirmed save). */
function playTone(freq: number, ms = 90): void {
  if (!ui.voiceOut || typeof window === "undefined") return;
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ac = new AC();
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.06, ac.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + ms / 1000);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start();
    osc.stop(ac.currentTime + ms / 1000);
    setTimeout(() => void ac.close().catch(() => {}), ms + 60);
  } catch { /* why: speech is optional (L7); typing still works without audio */ }
}

function speakReply(text: string): void {
  if (!ui.voiceOut || !ttsSupported()) return;
  void ttsEngine.speak(spokenReply(text), currentLang(), {
    onState: (state) => {
      const wasBusy = ui.speaking || ui.ttsState === "loading";
      ui.ttsState = state;
      ui.speaking = state === "speaking";
      if (state === "idle" || state === "error") {
        voiceDispatch({ type: "tts_end" });
        if (wasBusy && (ui.view.name === "home" || ui.view.name === "talk") && !document.getElementById("dynamic-chips")) {
          render();
          return;
        }
      } else {
        voiceDispatch({ type: "tts_start" });
      }
      syncOrbDom();
    },
  });
}

function syncOrbDom(): void {
  const orb = document.getElementById("voice-orb");
  if (orb) {
    orb.classList.toggle("is-speaking", ui.speaking || ui.ttsState === "loading");
    orb.classList.toggle("is-listening", ui.listening);
  }
  const status = document.getElementById("orb-status");
  if (status) {
    status.textContent = ui.listening
      ? L("mic")
      : ui.aiThinking
        ? "Thinking…"
        : ui.ttsState === "loading"
          ? "Loading voice…"
          : ui.speaking
            ? L("speaking")
            : (ui.voiceOut ? L("voice_on") : L("voice_off"));
    status.classList.toggle("is-live", ui.listening);
  }
  const stopBtn = document.getElementById("stop-voice-btn");
  if (stopBtn) stopBtn.hidden = !(ui.speaking || ui.ttsState === "loading");
}

function currentScreenContext() {
  return buildScreenContext(
    saved.session,
    saved.profile,
    ui.view,
    ui.lines.map((l) => ({ who: l.who, text: l.text })),
    dayKeyOf(nowCtx()),
  );
}

function refreshSuggestions(): void {
  if (!saved.session) return;
  const seq = ++suggestSeq;
  const ctx = currentScreenContext();
  void generateSuggestions(ctx, ui.aiConfig).then((list) => {
    if (seq !== suggestSeq || list.length === 0) return;
    ui.suggestions = list;
    const host = document.getElementById("dynamic-chips");
    if (host) {
      host.innerHTML = list.map((item) =>
        `<button class="prompt-chip" data-act="quick" data-text="${esc(item.utterance)}">${esc(item.label)}</button>`).join("");
    }
  }).catch(() => { /* keep existing chips */ });
}

function balanceText(b: number): string {
  if (b > 0) return `${L("udhaar")} ${money(b)}`;
  if (b < 0) return `${L("advance")} ${money(-b)}`;
  return L("settled");
}

function itemToRow(i: Item): SetupRow {
  return {
    name: i.name,
    unit: i.unit,
    price: i.defaultPaise === null ? "" : String(i.defaultPaise / 100),
    tax: i.taxRatePercent === null ? "" : String(i.taxRatePercent),
    hsn: i.hsn ?? "",
  };
}

// ---------- actions ----------

let advisorSeq = 0;
const LOCAL_ADVISOR_CLIENT = ollamaClient({ baseUrl: "http://127.0.0.1:5055/ollama", timeoutMs: 20000 });

function refreshAdvisor(force = false): void {
  const s = saved.session;
  if (!s) return;
  const now = nowCtx().now;
  const mem = ensureAdvisorMemory(saved.advisorMemory);
  const key = [
    saved.businessType ?? "trader",
    s.lang,
    s.ledger.entries.length,
    (saved.commitments?.events ?? []).length,
    (saved.reminders?.events ?? []).length,
    saved.cashOnHand?.paise ?? "none",
    Object.keys(mem.dismissed).join(","),
  ].join("|");
  if (!force && ui.advisorKey === key && (ui.advisor || ui.advisorLoading)) return;
  ui.advisorKey = key;
  const snap = computeIntel(saved, now);
  if (!snap) return;
  ui.advisor = snap.fallbackAdvice;
  ui.advisorLoading = true;
  const seq = ++advisorSeq;
  void advise({
    pack: snap.pack,
    names: snap.names,
    lang: s.lang,
    memory: mem,
    client: LOCAL_ADVISOR_CLIENT,
  }).then((res) => {
    if (seq !== advisorSeq) return;
    ui.advisorLoading = false;
    ui.advisor = res;
    if (ui.view.name === "home") render();
  }).catch(() => {
    if (seq !== advisorSeq) return;
    ui.advisorLoading = false;
  });
}

function loadFullDemo(businessType: BusinessType = saved.businessType ?? "trader"): void {
  saved = buildDemoSaved(currentLang(), dayKeyOf(nowCtx()), businessType);
  ui.lines = [];
  ui.suggestions = [];
  ui.notices.clear();
  ui.confirm = null;
  ui.activeDraft = null;
  ui.payableFormOpen = false;
  ui.advisorKey = "";
  ui.view = { name: "home" };
  persist();
  render();
  const name = saved.profile?.name ?? "Demo business";
  const greeting = currentLang() === "hi"
    ? `${name} खुल गया है। आप बोलकर बिक्री, उधार या हिसाब पूछ सकते हैं।`
    : currentLang() === "en"
      ? `${name} loaded. Speak a sale, or ask for your morning briefing or cash check.`
      : `${name} khul gaya hai. Morning briefing, cash check ya bikri bolkar pooch sakte hain.`;
  speakReply(greeting);
}

function onboardingPromptText(step: 1 | 2 | 3, lang: Lang): string {
  if (lang === "hi") {
    if (step === 1) return "अपनी दुकान का नाम बोलिए, या 'डेमो' बोलकर पूरा डेमो देखें।";
    if (step === 2) return "स्टार्टर कैटलॉग जोड़ने के लिए 'स्टार्टर' बोलिए, या आगे बढ़ने के लिए 'नेक्स्ट' बोलिए।";
    return "भाषा चुनिए — हिन्दी, हिंग्लिश या इंग्लिश — फिर 'शुरू' बोलिए।";
  }
  if (lang === "en") {
    if (step === 1) return "Speak your shop name, or say 'demo' to load the full sample business.";
    if (step === 2) return "Say 'starter' to load starter items, or say 'next' to continue.";
    return "Choose a language — Hindi, Hinglish, or English — then say 'start' to begin.";
  }
  if (step === 1) return "Apni dukaan ka naam boliye, ya 'demo' boliye poora demo dekhne ke liye.";
  if (step === 2) return "Starter catalog jodne ke liye 'starter' boliye, ya aage badhne ke liye 'next' boliye.";
  return "Bhasha chuniye — Hindi, Hinglish ya English — phir 'shuru' boliye.";
}

function runOnboardingVoice(text: string): void {
  const clean = text.trim();
  if (!clean) return;
  const low = clean.toLowerCase();
  const lang = currentLang();
  if (/\b(poora demo|full demo|demo business|demo kholo|demo)\b/i.test(low) || /डेमो/.test(clean)) {
    if (/\b(naam|name)\b/i.test(low)) {
      ui.setupDraft.shopName = "Mehta Electricals & Hardware";
      render();
      speakReply(lang === "hi" ? "डेमो नाम भर दिया गया है।" : "Demo shop name filled. Say 'next' to continue.");
      return;
    }
    loadFullDemo(ui.onbPreset);
    return;
  }
  if (/\b(sunao|padho|read|help|madad|guide)\b/i.test(low) || /सुनाओ|मदद/.test(clean)) {
    speakReply(onboardingPromptText(ui.onbStep, lang));
    return;
  }
  if (/\b(hindi|हिन्दी|हिंदी)\b/i.test(low)) {
    ui.lang = "hi";
    render();
    speakReply("हिन्दी चुनी गई।");
    return;
  }
  if (/\b(hinglish|हिंग्लिश)\b/i.test(low)) {
    ui.lang = "hinglish";
    render();
    speakReply("Hinglish chuni gayi.");
    return;
  }
  if (/\b(english|इंग्लिश)\b/i.test(low)) {
    ui.lang = "en";
    render();
    speakReply("English selected.");
    return;
  }
  if (/\b(back|peeche|piche|wapas|वापस|पीछे)\b/i.test(low)) {
    if (ui.onbStep > 1) {
      ui.onbStep = ui.onbStep === 3 ? 2 : 1;
      render();
      speakReply(onboardingPromptText(ui.onbStep, currentLang()));
    }
    return;
  }
  if (/\b(next|aage|आगे)\b/i.test(low)) {
    if (ui.onbStep === 1 && ui.setupDraft.shopName.trim() === "") {
      say(L("need_shop"), "error");
      render();
      speakReply(L("need_shop"));
      return;
    }
    if (ui.onbStep < 3) {
      ui.notices.clear();
      ui.onbStep = ui.onbStep === 1 ? 2 : 3;
      render();
      speakReply(onboardingPromptText(ui.onbStep, currentLang()));
    }
    return;
  }
  if (ui.onbStep === 1) {
    if (/\b(trader|wholesale|hardware)\b/i.test(low)) {
      ui.onbPreset = "trader";
      render();
      speakReply(lang === "hi" ? "व्यापारी चुना गया।" : "Trader preset selected.");
      return;
    }
    if (/\b(service|services|freelance)\b/i.test(low)) {
      ui.onbPreset = "service";
      render();
      speakReply(lang === "hi" ? "सर्विस चुना गया।" : "Services preset selected.");
      return;
    }
    if (/\b(retail|kirana|dukaan|shop)\b/i.test(low) && low.split(/\s+/).length <= 2) {
      ui.onbPreset = "retail";
      render();
      speakReply(lang === "hi" ? "किराना चुना गया।" : "Retail kirana preset selected.");
      return;
    }
    ui.setupDraft.shopName = clean;
    ui.notices.clear();
    render();
    speakReply(lang === "hi"
      ? `दुकान का नाम ${clean} सेट हो गया। आगे बढ़ने के लिए 'नेक्स्ट' बोलें।`
      : `Shop name set to ${clean}. Say 'next' to continue.`);
    return;
  }
  if (ui.onbStep === 2) {
    if (/\b(starter|catalog|items|item|load|स्टार्टर)\b/i.test(low)) {
      ui.setupRows = starterItemsFor(ui.onbPreset).map(itemToRow);
      render();
      speakReply(lang === "hi"
        ? "स्टार्टर कैटलॉग जुड़ गया। आगे बढ़ने के लिए 'नेक्स्ट' बोलें।"
        : "Starter catalog loaded. Say 'next' to continue.");
      return;
    }
  }
  if (ui.onbStep === 3) {
    if (/\b(test|awaaz|voice|टेस्ट)\b/i.test(low)) {
      speakReply(lang === "hi"
        ? "नमस्ते! लेखनी तैयार है।"
        : "Namaste! Lekhni tayaar hai.");
      return;
    }
    if (/\b(start|shuru|done|save|finish|शुरू)\b/i.test(low)) {
      const form = document.querySelector<HTMLFormElement>('form[data-form="setup"]');
      if (form) saveSetup(form);
      return;
    }
  }
  speakReply(onboardingPromptText(ui.onbStep, lang));
}

/** K21 §3 / K30: records a promised payment. Used by the typed form and by a confirmed voice entry. */
function recordPromise(remId: string, custId: string, promisedOn: string): void {
  const now = nowCtx().now;
  let remState = saved.reminders ?? { events: [] };
  remState = recordReminderEvent(remState, { type: "queue", reminderId: remId, customerId: custId, level: 1 }, now);
  remState = recordReminderEvent(remState, { type: "approve", reminderId: remId }, now);
  remState = recordReminderEvent(remState, { type: "share", reminderId: remId }, now);
  remState = recordReminderEvent(remState, { type: "promise", reminderId: remId, promisedOn, reason: "Promised via UI" }, now);
  saved = { ...saved, reminders: remState };
  ui.activeDraft = null;
  persist();
}

/** K30: writes a confirmed voice entry through the same writers as the typed forms. Cash and payables are owner-only. */
function commitEntry(p: EntryProposal): void {
  if (!saved.session) return;
  let done: string;
  if (p.kind === "cash.set") {
    saved = { ...saved, cashOnHand: { paise: p.paise, asOf: dayKeyOf(nowCtx()) } };
    persist();
    done = "Cash on hand update ho gaya.";
  } else if (p.kind === "payable.add") {
    saved = {
      ...saved,
      commitments: addCommitment(localActor(), saved.commitments ?? { events: [] },
        { label: p.label, amountPaise: p.amountPaise, dueDate: p.dueDate }, newId(), nowCtx().now, true),
    };
    persist();
    done = "Payable radar mein add ho gaya.";
  } else {
    // A promise needs the open reminder for that client (the draft on Home). Without it, nothing is written.
    const remId = ui.activeDraft?.customerId === p.customerId ? ui.activeDraft.reminderId : null;
    if (remId) {
      recordPromise(remId, p.customerId, p.promisedOn);
      done = `Vaada ${p.promisedOn} ke liye darj ho gaya. Radar update hua.`;
    } else {
      done = `Pehle ${p.customerName} ko yaad dilao, phir vaada boliye.`;
    }
  }
  ui.lines.push({ who: "app", text: done, time: shortTime() });
  ui.barOpen = true;
  render();
  speakReply(done);
}

function runText(text: string): void {
  const s = saved.session;
  const clean = text.trim();
  if (!s) { ui.view = { name: "setup" }; say(L("setup_needed"), "error"); render(); return; }
  if (clean === "") return;
  wispr.cancel();
  if (ui.view.name === "ca" && !ui.entry) {
    void runCaChat(s, clean);
    return;
  }

  // K30: a waiting voice entry takes haan or nahi. Any other sentence drops it and is read fresh.
  if (ui.entry) {
    const waiting = ui.entry;
    ui.entry = null;
    if (isApproval(clean)) { commitEntry(waiting); return; }
    if (isNo(clean)) {
      const reply = "Theek hai, kuch nahi likha.";
      ui.lines.push({ who: "you", text: clean, time: shortTime() }, { who: "app", text: reply, time: shortTime() });
      ui.draft = "";
      writeDraft("");
      render();
      speakReply(reply);
      return;
    }
  }
  const entry = parseEntry(clean, { customers: s.customers, now: nowCtx().now });
  if (entry) {
    ui.lines.push({ who: "you", text: clean, time: shortTime() });
    ui.draft = "";
    writeDraft("");
    ui.notices.clear();
    let reply: string;
    if (entry.kind === "clarify") reply = clarifyText(entry.reason);
    else if (entry.proposal.kind === "promise.record" && ui.activeDraft?.customerId !== entry.proposal.customerId) {
      reply = `Pehle ${entry.proposal.customerName} ko yaad dilao, phir vaada boliye.`;
    } else {
      ui.entry = entry.proposal;
      const card = proposalCard(entry.proposal);
      reply = [card.head, ...card.points].join("\n");
    }
    ui.lines.push({ who: "app", text: reply, time: shortTime() });
    ui.barOpen = true;
    render();
    speakReply(reply);
    return;
  }

  // K29 §1: "Remind <client>" opens the K21 draft on Home only. Nothing is sent; the owner taps Open WhatsApp.
  const remindId = matchRemindPhrase(clean, s.customers);
  if (remindId) {
    const draft = prepareReminderDraft(saved, remindId, nowCtx().now);
    if (!draft) { say("No overdue balance to remind for that client.", "info"); render(); return; }
    goto({ name: "home" });
    ui.activeDraft = draft;
    render();
    return;
  }

  // The bar's command path (agentBar.ts). Only explicit navigation words change the page; money and query commands never do.
  const state = { session: s, view: ui.view.name };
  if (BAR_AI) {
    void runBarCommandAsync(state, clean, nowCtx(), BAR_AI).then((res) => applyBarResult(res, clean));
    return;
  }
  applyBarResult(runBarCommand(state, clean, nowCtx()), clean);
}

function readCurrentScreenAloud(s: Session, overrideView?: View): string {
  const view = overrideView ?? ui.view;
  const lastApp = view.name === "home" || view.name === "talk"
    ? ([...ui.lines].reverse().find((l) => l.who === "app")?.text ?? null)
    : null;
  return accountantSummaryForScreen({
    session: s,
    profile: saved.profile,
    view: view.name === "ca" ? { name: "today" } : view,
    nowIso: nowCtx().now,
    dayKey: dayKeyOf(nowCtx()),
    lastReply: lastApp,
  });
}

function applyBarResult(r: BarResult, clean: string): void {
  const s = saved.session;
  if (!s) return;
  ui.barOpen = true;
  if (r.kind === "nav" && r.nav) {
    const nav = r.nav;
    ui.draft = "";
    writeDraft("");
    syncBarBox();
    let spoken = "";
    switch (nav.type) {
        case "navigate":
          goto({ name: nav.view });
          spoken = nav.view === "home" || nav.view === "talk"
            ? (currentLang() === "hi" ? `${L(TITLES[nav.view])} खुल गया।` : `${L(TITLES[nav.view])} opened.`)
            : readCurrentScreenAloud(s);
          break;
        case "open_customer":
          goto({ name: "customer", id: nav.customerId });
          spoken = readCurrentScreenAloud(s);
          break;
        case "read_screen":
          spoken = readCurrentScreenAloud(s);
          break;
        case "filter_khata": {
          const map = { sab: "all", baaki: "due", advance: "adv", aaj: "today" } as const;
          ui.chip = map[nav.filter];
          if (ui.view.name !== "khata") goto({ name: "khata" });
          else render();
          spoken = readCurrentScreenAloud(s);
          break;
        }
        case "pick_item": {
          if (ui.view.name === "bills") {
            const bills = [...s.ledger.bills].reverse();
            const picked = bills[nav.position];
            if (picked) {
              goto({ name: "bill", id: picked.id });
              spoken = readCurrentScreenAloud(s);
            } else {
              spoken = L("no_bills");
            }
          } else {
            const rows = ui.view.name === "khata" ? khataList(s) : owedRows(s, 5);
            const picked = rows[nav.position];
            if (picked) {
              goto({ name: "customer", id: picked.customer.id });
              spoken = readCurrentScreenAloud(s);
            } else {
              spoken = L("none_owes");
            }
          }
          break;
        }
        case "stop_speaking":
          stopSpeech();
          ui.barOpen = false;
          render();
          break;
        case "set_continuous":
          ui.continuous = nav.enabled;
          try { storage()?.setItem(CONTINUOUS_KEY, ui.continuous ? "1" : "0"); } catch { /* why: storage may be blocked */ }
          render();
          spoken = currentLang() === "hi"
            ? (ui.continuous ? "लगातार सुनना चालू है।" : "लगातार सुनना बंद है।")
            : (ui.continuous ? "Continuous listening is on." : "Continuous listening is off.");
          break;
        case "set_lang":
          saved = { ...saved, session: { ...s, lang: nav.lang } };
          persist();
          render();
          spoken = nav.lang === "hi" ? "अब हम हिन्दी में बात करेंगे।" : nav.lang === "en" ? "Switched to English." : "Ab Hinglish mein baat karenge.";
          break;
        case "set_voice":
          ui.voiceOut = nav.enabled;
          try { storage()?.setItem(VOICE_KEY, ui.voiceOut ? "1" : "0"); } catch { /* why: storage may be blocked; the value stays in memory for this visit */ }
          if (!ui.voiceOut) { ttsEngine.stop(); ui.speaking = false; ui.ttsState = "idle"; }
          render();
          if (ui.voiceOut) spoken = currentLang() === "hi" ? "आवाज़ चालू हो गई है।" : "Voice is on.";
          break;
        case "set_theme":
          ui.theme = nav.theme;
          applyTheme(ui.theme);
          try { storage()?.setItem(THEME_KEY, ui.theme); } catch { /* why: storage may be blocked; the value stays in memory for this visit */ }
          render();
          break;
        case "load_demo":
          loadFullDemo();
          return;
        case "share_last_bill": {
          const last = s.ledger.bills[s.ledger.bills.length - 1];
          if (last && saved.profile) void shareBill(billText(s, saved.profile, last));
          spoken = last ? `Bill ${last.number} ready to share.` : L("no_bills");
          break;
        }
        case "go_back":
          goto(ui.view.name === "bill" ? { name: "bills" } : ui.view.name === "customer" ? { name: "khata" } : { name: "home" });
          break;
        case "customer_bill":
        case "customer_payment": {
          const isPay = nav.type === "customer_payment";
          const curView = ui.view;
          const c = curView.name === "customer" ? s.customers.find((x) => x.id === curView.id) : null;
          if (c) {
            ui.draft = `${c.name} ${isPay ? "ne " : "ko "}`;
            writeDraft(ui.draft);
            goto({ name: "talk" });
            ui.typeOpen = true;
            renderBar();
            focusBar();
            spoken = isPay ? `${c.name} se kitna payment mila?` : `${c.name} ko kya bill likhna hai?`;
          } else {
            spoken = isPay ? "Kis grahak se payment lena hai?" : "Kis grahak ka bill banana hai?";
          }
          break;
        }
        case "customer_statement": {
          const curView = ui.view;
          const c = curView.name === "customer" ? s.customers.find((x) => x.id === curView.id) : null;
          if (c && saved.profile) {
            const msg = buildMessage("statement", {
              shopName: saved.profile.name,
              customerName: c.name,
              balancePaise: balance(s.ledger, c.id),
              statementLines: statementLines(s.ledger.entries, c.id),
            }, currentLang());
            void shareBill(msg);
            spoken = `${c.name} ka hisaab share ke liye taiyaar hai.`;
          } else {
            spoken = "Pehle kisi grahak ka khata kholein.";
          }
          break;
        }
        case "bill_pdf": {
          const curView = ui.view;
          const b = curView.name === "bill"
            ? s.ledger.bills.find((x) => x.id === curView.id)
            : s.ledger.bills[s.ledger.bills.length - 1];
          if (b) {
            void downloadBillPdf(s, b);
            spoken = `Bill ${b.number} PDF download ho raha hai.`;
          } else {
            spoken = L("no_bills");
          }
          break;
        }
        case "bill_copy": {
          const curView = ui.view;
          const b = curView.name === "bill"
            ? s.ledger.bills.find((x) => x.id === curView.id)
            : s.ledger.bills[s.ledger.bills.length - 1];
          if (b && saved.profile) {
            void navigator.clipboard?.writeText(billText(s, saved.profile, b));
            spoken = `Bill ${b.number} copy ho gaya.`;
          } else {
            spoken = L("no_bills");
          }
          break;
        }
        case "bill_upi": {
          const curView = ui.view;
          const b = curView.name === "bill"
            ? s.ledger.bills.find((x) => x.id === curView.id)
            : s.ledger.bills[s.ledger.bills.length - 1];
          if (b && saved.profile) {
            const doc = billDocumentFor(s, saved.profile, b);
            spoken = doc.upiLink ? `${b.number} ke liye UPI QR screen par hai.` : "UPI ID setup mein jodein.";
          } else {
            spoken = L("no_bills");
          }
          break;
        }
        case "setup_reset": {
          resetToOnboarding();
          return;
        }
      }
      if (spoken) speakReply(spoken);
      return;
  }

  const turn = r;
  const ts = shortTime();

  // If the user asked a screen-level accountant question ("khata kaisa chal raha hai", "aaj ka hisaab batao",
  // "bills ka haal", "setup check"), answer with the thoughtful accountant summary instead of a generic clarify/1-liner.
  const screenTarget = !s.pending ? detectScreenQuestionTarget(clean) : null;
  if (
    screenTarget &&
    (turn.intent === "unknown" ||
      (screenTarget === "today" && turn.intent === "query_daily_total") ||
      (turn.intent === "clarify" && screenTarget !== "today"))
  ) {
    const targetView: View = (ui.view.name === "customer" && screenTarget === "khata")
      || (ui.view.name === "bill" && screenTarget === "bills")
      ? ui.view
      : { name: screenTarget };
    const summary = readCurrentScreenAloud(s, targetView);
    ui.lines.push({ who: "you", text: clean, time: ts }, { who: "app", text: summary, time: ts });
    ui.draft = "";
    writeDraft("");
    syncBarBox();
    ui.notices.clear();
    render();
    speakReply(summary);
    return;
  }

  // Route open-ended contextual questions (when no confirmation is pending and K04 returned unknown)
  // to the lightweight screen-aware AI assistant. Money writes ALWAYS stay in the K05 engine.
  if (!s.pending && turn.intent === "unknown") {
    ui.lines.push({ who: "you", text: clean, time: ts });
    ui.draft = "";
    writeDraft("");
    syncBarBox();
    ui.notices.clear();
    const intelMatch = matchVoiceIntel(clean, saved, ui.advisor, nowCtx().now);
    if (intelMatch) {
      if (intelMatch.kind === "remind") ui.activeDraft = intelMatch.draft;
      ui.lines.push({ who: "app", text: intelMatch.spoken, time: shortTime() });
      render();
      speakReply(intelMatch.spoken);
      return;
    }
    ui.aiThinking = true;
    render();
    void ask(clean, {
      state: s.ledger, customers: s.customers, items: s.items, now: nowCtx().now, lang: s.lang, client: LOCAL_ADVISOR_CLIENT,
    }).then((k20) => {
      if (k20.kind === "answer") {
        ui.aiThinking = false;
        ui.lines.push({ who: "app", text: k20.answer.text, time: shortTime() });
        render();
        speakReply(k20.answer.text);
        return;
      }
      const ctx = currentScreenContext();
      void askAssistant(clean, ctx, ui.aiConfig).then((ans) => {
        ui.aiThinking = false;
        ui.lines.push({ who: "app", text: ans.text, time: shortTime() });
        if (ans.suggestions.length > 0) ui.suggestions = ans.suggestions;
        render();
        speakReply(ans.text);
      }).catch(() => {
        ui.aiThinking = false;
        ui.lines.push({ who: "app", text: turn.reply, time: shortTime() });
        render();
        speakReply(turn.reply);
      });
    });
    return;
  }

  saved = { ...saved, session: turn.session };
  ui.lines.push({ who: "you", text: clean, time: ts }, { who: "app", text: turn.reply, time: ts });
  ui.draft = "";
  writeDraft("");
  syncBarBox();
  ui.notices.clear();
  persist();
  render();
  if (turn.outcome === "saved") {
    playTone(660, 110);
    hapticTick(navigator);
  }
  speakReply(turn.reply);
}

// K06 §8. The mic button. The first press starts the mic (the model loads on that press). A press while the mic
// is open cancels any spoken reply, sends what was heard, and closes the mic.
// The mic also sends at each 5 s pause, and closes after 60 s with no text (rules in src/voice/listenController.ts).
interface MicRun {
  ctl: ListenController;
  manual: boolean; // push-to-talk: one tap starts, the next tap sends everything said
  capture: MicCapture;
  timer: number;
  queue: Promise<void>;
  lang: Lang;
  shopId: string;
}
let micRun: MicRun | null = null;
let micStarting = false;
const localStt = new LocalStt(browserLoader());
const localVoice = new VoiceInput({
  cloud: null, onDevice: new LocalWhisperProvider(localStt), cloudEnabled: false,
  cap: new DailyCostCap(0), cloudCeilingPaise: 0, lowConfidenceBelow: 0.6,
});

async function listen(): Promise<void> {
  const s = saved.session;
  const lang = currentLang();
  const shopId = s?.shop.id ?? "onboarding";
  // K26 §1: tapping the orb while a reply plays stops the reply; the next tap starts listening.
  if (ui.speaking || ui.ttsState === "loading") {
    stopSpeech();
    render();
    return;
  }
  if (micRun) { endMic("user"); return; }
  if (micStarting) return;
  if (!voiceSupported()) {
    ui.typeOpen = true;
    say(L("no_voice"));
    render();
    document.getElementById("typebox")?.focus();
    return;
  }
  micStarting = true;
  voiceDispatch({ type: "start" });
  playTone(520, 75);
  ui.listening = true;
  say(voiceReply(lang, "model_loading"));
  render();
  let shown = -1;
  try {
    await localStt.ensureLoaded(({ percent }) => {
      if (percent === null || percent - shown < 5) return;
      shown = percent;
      say(`${voiceReply(lang, "model_loading")} ${percent}%`);
      render();
    });
  } catch {
    // The model did not load. Typing still works; the notice says so.
    micStarting = false;
    ui.listening = false;
    voiceDispatch({ type: "error", message: "model" });
    say(voiceReply(lang, "type_instead"));
    render();
    document.getElementById("typebox")?.focus();
    return;
  }
  let capture: MicCapture;
  try {
    capture = await openMic((rms) => { if (micRun) onMicLevel(micRun, rms); });
  } catch {
    micStarting = false;
    ui.listening = false;
    ui.typeOpen = true;
    voiceDispatch({ type: "error", message: "mic" });
    say(voiceReply(lang, "mic_denied"));
    render();
    document.getElementById("typebox")?.focus();
    return;
  }
  const run: MicRun = {
    ctl: new ListenController(Date.now()), capture, timer: 0, queue: Promise.resolve(), lang, shopId,
    manual: !ui.continuous,
  };
  run.timer = window.setInterval(() => micTick(run), 250);
  micRun = run;
  micStarting = false;
  voiceDispatch({ type: "mic_ready" });
  say(run.manual ? manualHint(lang) : voiceReply(lang, "listening"));
  render();
}

/** Push-to-talk: the mic waits for the whole thought. The next tap on the mic sends it. */
function manualHint(lang: Lang): string {
  return lang === "en" ? "Listening. Tap the mic when you finish."
    : lang === "hi" ? "सुन रहा हूँ। खत्म होने पर माइक दबाएँ।"
    : "Sun raha hoon. Khatam hone par mic dabayein.";
}

function onMicLevel(run: MicRun, rms: number): void {
  // Drop mic audio while the assistant itself is speaking so TTS playback doesn't trigger a self-echo loop.
  if (ui.speaking || ui.ttsState === "loading") { run.capture.take(); return; }
  const a = run.ctl.level(rms, Date.now());
  if (a?.kind === "segment" && !run.manual) queueSegment(run); // push-to-talk waits for the tap
}

function micTick(run: MicRun): void {
  const a = run.ctl.tick(Date.now());
  if (!a) return;
  if (a.kind === "segment") { if (!run.manual) queueSegment(run); }
  else endMic("idle");
}

/** Cuts the audio heard so far and sends it to the local model. Segments transcribe one after another. */
function queueSegment(run: MicRun): boolean {
  const pcm = run.capture.take();
  if (pcm.length < STT_RATE / 4 || !hasSpeechEnergy(pcm)) return false; // under 0.25s or pure silence: nothing to send
  voiceDispatch({ type: "speech_start" });
  voiceDispatch({ type: "segment", text: "" });
  const blob = encodeWav(pcm); // in memory for this one call; dropped after transcription
  say(run.lang === "en" ? "Transcribing…" : run.lang === "hi" ? "समझ रहा हूँ…" : "Samajh raha hoon…");
  render();
  run.queue = run.queue.then(async () => {
    const s = saved.session;
    const out = await localVoice.transcribe({
      shopId: run.shopId, dayKey: s ? dayKeyOf(nowCtx()) : "", lang: run.lang, audio: blob,
      hintTerms: s ? [...s.items.map((i) => i.name), ...s.customers.map((c) => c.name)] : [],
    });
    if (!out.ok) {
      if (out.reason === "silence") voiceBackToListening();
      else voiceDispatch({ type: "error", message: out.message });
      if (out.reason !== "silence") { say(out.message, "error"); render(); }
      else if (micRun === run) { say(voiceReply(run.lang, "listening")); render(); }
      else { ui.notices.clear(); render(); }
      return;
    }
    run.ctl.text(Date.now());
    ui.notices.clear();
    if (!s) {
      runOnboardingVoice(out.text);
      voiceBackToListening();
      return;
    }
    const box = document.getElementById("typebox") as HTMLTextAreaElement | null;
    if (box) box.value = out.text; // the transcript appears in the composer as typed text
    runText(out.text);
    voiceBackToListening();
  });
  return true;
}

function endMic(reason: "user" | "idle"): void {
  const run = micRun;
  if (!run) return;
  let queued = false;
  if (reason === "user") {
    for (const a of run.ctl.press()) if (a.kind === "segment") queued = queueSegment(run) || queued;
    // Even if voice level stayed below SPEECH_RMS, transcribe whatever was recorded when user taps stop.
    if (!queued) queued = queueSegment(run);
  }
  clearInterval(run.timer);
  micRun = null;
  voiceDispatch({ type: "stop" });
  run.capture.close();
  ui.listening = false;
  if (!queued) say(voiceReply(run.lang, "mic_closed"));
  render();
}

function addCustomer(name: string, force = false): void {
  const s = saved.session;
  if (!s) return;
  const r = addCustomerOutcome(s.customers, name, newId, force);
  if (r.kind === "empty") { say(L("need_name"), "error"); render(); return; }
  if (r.kind === "duplicate") { ui.dup = { existingId: r.existingId, name: r.name }; ui.notices.clear(); render(); return; }
  const c = r.customer;
  saved = { ...saved, session: { ...s, customers: [...s.customers, c] } };
  ui.dup = null;
  ui.newOpen = false;
  ui.notices.clear();
  persist();
  ui.view = { name: "customer", id: c.id };
  render();
}

function reverseMoneyEntry(entryId: string): void {
  const s = saved.session;
  if (!s) return;
  try {
    const ledger = reverseEntry(s.ledger, { reversalId: newId(), entryId, createdAt: nowCtx().now, confirmedByUser: true });
    saved = { ...saved, session: { ...s, ledger } };
    hapticTick(navigator);
    ui.notices.clear();
    persist();
  } catch (e) {
    if (!(e instanceof LedgerError)) throw e;
    say(L("err_refused"), "error");
  }
  ui.confirm = null;
  render();
}

function cancelSavedBill(billId: string, reason: string): void {
  const s = saved.session;
  if (!s) return;
  if (reason.trim() === "") { say(L("need_name"), "error"); render(); return; }
  try {
    const ledger = cancelBill(s.ledger, { billId, reversalId: newId(), reason: reason.trim(), createdAt: nowCtx().now, confirmedByUser: true });
    saved = { ...saved, session: { ...s, ledger } };
    hapticTick(navigator);
    ui.notices.clear();
    persist();
  } catch (e) {
    if (!(e instanceof LedgerError)) throw e;
    say(L("err_refused"), "error");
  }
  ui.confirm = null;
  render();
}

async function shareBill(text: string): Promise<void> {
  const nav = navigator;
  const r = await shareText(text, {
    share: typeof nav.share === "function" ? (d) => nav.share(d) : undefined,
    copy: (t) => nav.clipboard.writeText(t),
  });
  if (r === "cancelled") return;
  if (r === "shared") ui.notices.clear();
  else if (r === "copied") say(L("copied"));
  else if (r === "share_failed_copied") say(L("share_failed_copied"), "error");
  else say(L("share_failed"), "error");
  render();
}

let cachedFontBytes: Uint8Array | null = null;
async function downloadBillPdf(s: Session, bill: Bill): Promise<void> {
  if (!saved.profile) return;
  try {
    const [{ renderBillPdf }, fontBytes] = await Promise.all([
      import("../pdf/billPdf"),
      cachedFontBytes
        ? Promise.resolve(cachedFontBytes)
        : fetch(devanagariFontUrl).then((r) => r.arrayBuffer()).then((buf) => {
          cachedFontBytes = new Uint8Array(buf);
          return cachedFontBytes;
        }),
    ]);
    const doc = billDocumentFor(s, saved.profile, bill);
    const bytes = await renderBillPdf(doc, fontBytes);
    const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${bill.number.replace(/[^a-zA-Z0-9_-]+/g, "-")}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    say(L("pdf_ready"));
    render();
  } catch (err) {
    say(err instanceof Error ? err.message : "PDF failed", "error");
    render();
  }
}

async function downloadStatementPdf(s: Session, customerId: string): Promise<void> {
  if (!saved.profile) return;
  const c = s.customers.find((x) => x.id === customerId);
  if (!c) return;
  try {
    const [{ renderStatementPdf }, fontBytes] = await Promise.all([
      import("../pdf/statementPdf"),
      cachedFontBytes
        ? Promise.resolve(cachedFontBytes)
        : fetch(devanagariFontUrl).then((r) => r.arrayBuffer()).then((buf) => {
          cachedFontBytes = new Uint8Array(buf);
          return cachedFontBytes;
        }),
    ]);
    const phone = phoneOf(saved.customerRecords ?? [], c.id);
    const today = dayKeyOf(nowCtx());
    const fromDate = `${today.slice(0, 4)}-04-01`;
    const doc = buildStatementDocument({
      shop: saved.profile,
      ledger: s.ledger,
      customerId: c.id,
      customerName: c.name,
      customerPhone: phone ? `***${phone.last4}` : null,
      fromDate: fromDate > today ? `${Number(today.slice(0, 4)) - 1}-04-01` : fromDate,
      toDate: today,
      nowIso: nowCtx().now,
      creditLimitPaise: saved.creditRules?.[c.id]?.creditLimitPaise ?? null,
    });
    const bytes = await renderStatementPdf(doc, fontBytes);
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `statement-${c.name.replace(/[^a-zA-Z0-9_-]+/g, "-")}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    say(L("pdf_ready"));
    render();
  } catch (err) {
    say(err instanceof Error ? err.message : "Statement PDF failed", "error");
    render();
  }
}

function readSetupForm(form: HTMLFormElement): void {
  const f = new FormData(form);
  const v = (k: string) => String(f.get(k) ?? "");
  ui.setupDraft = {
    shopName: f.has("shop_name") ? v("shop_name") : ui.setupDraft.shopName,
    address: f.has("address") ? v("address") : ui.setupDraft.address,
    phone: f.has("shop_phone") ? v("shop_phone") : ui.setupDraft.phone,
    taxStatus: f.has("tax_status") ? ((v("tax_status") || ui.setupDraft.taxStatus) as TaxStatus) : ui.setupDraft.taxStatus,
    gstin: f.has("gstin") ? v("gstin") : ui.setupDraft.gstin,
    stateCode: f.has("state_code") ? v("state_code") : ui.setupDraft.stateCode,
    upiId: f.has("upi_id") ? v("upi_id") : ui.setupDraft.upiId,
    prefix: f.has("prefix") ? (v("prefix") || "INV") : ui.setupDraft.prefix,
  };
  const rows = [...form.querySelectorAll<HTMLElement>("[data-row]")];
  if (rows.length > 0) {
    ui.setupRows = rows.map((r) => ({
      name: r.querySelector<HTMLInputElement>("[name=item_name]")?.value ?? "",
      unit: r.querySelector<HTMLSelectElement>("[name=item_unit]")?.value ?? "kg",
      price: r.querySelector<HTMLInputElement>("[name=item_price]")?.value ?? "",
      tax: r.querySelector<HTMLInputElement>("[name=item_tax]")?.value ?? "",
      hsn: r.querySelector<HTMLInputElement>("[name=item_hsn]")?.value ?? "",
      confirmSuggestion: r.querySelector<HTMLInputElement>("[name=item_suggest_ok]")?.checked ?? false,
    }));
  }
}

function saveSetup(form: HTMLFormElement): void {
  readSetupForm(form);
  const d = ui.setupDraft;
  const taxStatus = d.taxStatus;
  const gstDraft = taxStatus === "regular";
  const shopName = d.shopName.trim();
  if (shopName === "") { say(L("need_shop"), "error"); render(); return; }
  if (taxStatus === "regular" && d.gstin.trim() === "") {
    ui.setupOptionalOpen = true;
    say(L("need_gstin"), "error");
    render();
    return;
  }

  const items: Item[] = [];
  for (const r of ui.setupRows) {
    if (r.name.trim() === "") continue;
    const price = r.price.trim() === "" ? null : parseRupeesToPaise(r.price);
    const tax = parseTaxPercent(r.tax);
    if (r.price.trim() !== "" && price === null) { say(`${r.name}: ${L("price")}`, "error"); render(); return; }
    if (tax === undefined) { say(`${r.name}: ${L("tax_rate")}`, "error"); render(); return; }
    // K02 §5 / CLAUDE.md rule 5: a suggestion is saved only when the owner ticked its confirm box. Otherwise the item is "tax not set".
    const suggestion = gstDraft ? suggestTaxRate({ name: r.name, hsn: r.hsn }) : null;
    const resolved = resolveItemTax({ typedRate: tax, typedHsn: r.hsn, suggestion, ownerConfirmed: r.confirmSuggestion === true });
    items.push({ name: r.name.trim(), aliases: [], unit: r.unit, taxRatePercent: resolved.taxRatePercent, defaultPaise: price, hsn: resolved.hsn });
  }
  // Items enter the table only from the rows the shopkeeper sees and saves here (L5). Starter defaults are never saved silently.
  const finalItems = items;

  const profile: Profile = {
    name: shopName,
    address: d.address.trim(),
    phone: d.phone.trim(),
    gstin: taxStatus === "unregistered" ? null : d.gstin.trim() || null,
    stateCode: taxStatus === "unregistered" ? null : d.stateCode.trim() || null,
    upiId: d.upiId.trim() || null,
  };
  const prefix = (d.prefix.trim() || "INV").toUpperCase().replace(/[^A-Z0-9]/g, "") || "INV";
  const shop = { id: saved.session?.shop.id ?? newId(), prefix, taxStatus };
  const session: Session = saved.session
    ? { ...saved.session, shop, items: finalItems }
    : startSession(shop, finalItems, ui.lang);
  // K27: the preset picked in onboarding is saved with the shop; an existing shop keeps its type.
  saved = { session, profile, businessType: saved.session ? saved.businessType : ui.onbPreset };
  say(L("saved_ok"));
  ui.view = { name: "home" };
  persist();
  render();
}

// ---------- views ----------

/** Language and theme. In the header only before sign-in; after that they live in Setup, off the home screen. */
function displayControlsHtml(extra = ""): string {
  const langs: [Lang, string][] = [["hi", "हिन्दी"], ["hinglish", "Hinglish"], ["en", "EN"]];
  const cur = currentLang();
  const switcher = langs.map(([code, name]) =>
    `<button class="chip-btn" data-act="lang" data-lang="${code}" aria-pressed="${code === cur}">${name}</button>`).join("");
  const isDark = ui.theme === "dark";
  const themeBtn = `<button class="icon-btn" data-act="toggle-theme" aria-label="Toggle theme">${isDark ? ICO.sun : ICO.moon}</button>`;
  return `<div class="seg" role="group" aria-label="${esc(L("lang_label"))}">${switcher}</div>
      <div class="ctrl-group">${extra}${themeBtn}</div>`;
}

function header(title: string, back: boolean): string {
  const voiceToggle = saved.session ? "" : `<button class="chip-btn voice-toggle" data-act="toggle-voice" aria-pressed="${ui.voiceOut}" aria-label="${esc(ui.voiceOut ? L("voice_on") : L("voice_off"))}">
    ${ui.voiceOut ? ICO.volOn : ICO.volOff}<span>${esc(ui.voiceOut ? L("voice_on") : L("voice_off"))}</span>
  </button>`;
  const isHome = ui.view.name === "home";
  return `<header class="topbar">
    <div class="topbar-main">
      ${back ? `<button class="icon-btn" data-act="back" aria-label="${esc(L("back"))}">${ICO.back}</button>` : `<span class="brand-mark" aria-hidden="true">ले</span>`}
      <div class="title-wrap">
        <h1 class="${isHome ? "brand-word" : ""}">${esc(title)}</h1>
        ${saved.profile && isHome ? `<span class="shop-sub">${esc(saved.profile.name)}</span>` : ""}
        ${saved.session ? syncChipHtml() : ""}
      </div>
    </div>
    <div class="topbar-controls">
      ${saved.session
        ? `<button class="icon-btn" data-act="go" data-to="setup" aria-label="${esc(L("btn_setup"))}">${ICO.gear}</button>`
        : displayControlsHtml(voiceToggle)}
    </div>
  </header>`;
}

/** K17 §3.2: one notice region for the page. Info lines fade; errors stay until dismissed. */
function say(text: string, type: NoticeType = "info"): void {
  const id = ui.notices.push(text, type, Date.now());
  if (type !== "info") return;
  setTimeout(() => {
    if (!ui.notices.dismiss(id)) return;
    paintNotices();
    renderBar();
  }, INFO_FADE_MS);
}

function paintNotices(): void {
  const el = document.getElementById("notices");
  if (el) el.innerHTML = noticeItemsHtml();
}

function noticeItemsHtml(): string {
  return ui.notices.list().map((n) => `<p class="notice ${n.type}" role="${n.type === "error" ? "alert" : "status"}">${esc(n.text)}${n.type === "error"
    ? ` <button class="link-btn" data-act="notice-dismiss" data-id="${n.id}">${esc(L("bar_close"))}</button>` : ""}</p>`).join("");
}

function notice(): string {
  return `<div class="notices" id="notices" aria-live="polite">${noticeItemsHtml()}</div>`;
}

// The floating Lekhni circle opens the agent sheet from any page. The sheet holds the latest reply card, the typing box, the mic and mute.
// It sits outside #app, which render() rewrites, so typing keeps its focus while the page changes.
function barSkeleton(): string {
  return `<button id="agent-fab" class="agent-fab" data-act="bar-toggle" type="button" aria-controls="agent-sheet" aria-expanded="false" aria-label="${esc(L("bar_label"))}"><span aria-hidden="true">ले</span></button>
  <section id="agent-sheet" class="agent-sheet" aria-label="${esc(L("bar_label"))}" hidden>
    <div class="agent-sheet-head">
      <p id="bar-status" class="agent-status" aria-live="polite"></p>
      <button class="icon-btn agent-close" data-act="bar-close" type="button" aria-label="${esc(L("bar_close"))}">${ICO.x}</button>
    </div>
    <div id="agent-card" class="agent-card" aria-live="polite"></div>
    <form class="agent-form" data-form="type" role="search">
      <button id="bar-mic" class="bar-btn bar-mic" data-act="mic" type="button">${ICO.mic}</button>
      <label class="sr" for="typebox">${esc(L("type_placeholder"))}</label>
      <textarea id="typebox" name="text" rows="1" autocomplete="off"></textarea>
      <button class="bar-btn bar-send" type="submit" hidden aria-label="${esc(L("send"))}">${ICO.send}</button>
      <button id="bar-mute" class="bar-btn bar-mute" data-act="toggle-voice" type="button"></button>
    </form>
  </section>`;
}

function barStatus(): string {
  const s = saved.session;
  if (!s) return L("setup_needed");
  if (ui.listening) return L("mic");
  if (ui.aiThinking) return "Thinking…";
  if (ui.speaking || ui.ttsState === "loading") return L("speaking");
  if (s.pending) return L("readback_title");
  const top = ui.notices.latest();
  if (top) return top.text;
  return ""; // ready: silent. The placeholder already says "Boliye ya likhiye".
}

/** The sheet shows the latest exchange only: what was said, one structured reply, and any money read-back waiting. */
function agentCardHtml(s: Session): string {
  const lastApp = [...ui.lines].reverse().find((l) => l.who === "app") ?? null;
  const lastYou = [...ui.lines].reverse().find((l) => l.who === "you") ?? null;
  const you = lastYou ? `<p class="agent-you"><span class="you-tag">${esc(L("you_said"))}</span> ${esc(lastYou.text)}</p>` : "";
  const reply = ui.entry ? entryCardHtml(ui.entry) : lastApp ? replyCardHtml(lastApp.text) : `<p class="agent-empty">${esc(L("bar_ready"))}</p>`;
  return `${you}${reply}${s.pending ? pendingCard(s) : ""}`;
}

function renderBar(): void {
  const root = document.getElementById("agent-bar");
  if (!root) return;
  if (!root.firstElementChild) {
    root.innerHTML = barSkeleton();
    root.classList.add("boot"); // no slide on first paint
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove("boot")));
  }
  const s = saved.session;
  const open = ui.barOpen && s !== null;
  const busy = ui.listening || ui.speaking || ui.ttsState === "loading" || ui.aiThinking;
  const fab = root.querySelector<HTMLButtonElement>("#agent-fab");
  if (fab) {
    fab.hidden = s === null;
    fab.classList.toggle("is-live", busy);
    fab.setAttribute("aria-expanded", String(open));
  }
  const sheet = root.querySelector<HTMLElement>("#agent-sheet");
  if (sheet) sheet.hidden = !open;
  const card = root.querySelector<HTMLElement>("#agent-card");
  if (card && open && s) card.innerHTML = agentCardHtml(s);
  const box = document.getElementById("typebox") as HTMLTextAreaElement | null;
  if (box) {
    box.placeholder = L("bar_ready");
    box.setAttribute("aria-label", L("bar_label"));
    if (document.activeElement !== box && box.value !== ui.draft) box.value = ui.draft;
  }
  const mic = root.querySelector<HTMLButtonElement>("#bar-mic");
  if (mic) {
    mic.setAttribute("aria-label", L("mic"));
    mic.setAttribute("aria-pressed", String(ui.listening));
    mic.classList.toggle("is-live", ui.listening);
  }
  const mute = root.querySelector<HTMLButtonElement>("#bar-mute");
  if (mute) {
    mute.innerHTML = ui.voiceOut ? ICO.volOn : ICO.volOff;
    mute.setAttribute("aria-pressed", String(ui.voiceOut));
    mute.setAttribute("aria-label", ui.voiceOut ? L("voice_on") : L("voice_off"));
  }
  syncBarSend();
  const status = root.querySelector<HTMLElement>("#bar-status");
  if (status) status.textContent = barStatus();
  root.classList.toggle("is-live", busy);
}

/** The send button only appears once there is something to send. Enter and dictation submit without it. */
function syncBarSend(): void {
  const send = document.querySelector<HTMLButtonElement>("#agent-bar .bar-send");
  if (send) send.hidden = ui.draft.trim() === "";
}

/** Clears the bar's text box after a command. Called only from the page's own handlers, never from typing. */
function syncBarBox(): void {
  const box = document.getElementById("typebox") as HTMLTextAreaElement | null;
  if (box) box.value = ui.draft;
}

/** Opens the agent sheet (the floating circle, [⌨], or a keystroke) and focuses its typing box. */
function focusBar(): void {
  if (!ui.barOpen) {
    ui.barOpen = true;
    ui.typeOpen = true;
    renderBar();
  }
  document.getElementById("typebox")?.focus();
}

function promptChips(): string {
  const bType = saved.businessType ?? "trader";
  const presetPrompts = BUSINESS_PRESETS[bType]?.quickPrompts[currentLang()] ?? QUICK_PROMPTS[currentLang()];
  const items = ui.suggestions.length > 0
    ? ui.suggestions
    : presetPrompts.map((p) => ({ label: p, utterance: p, kind: "query" as const }));
  // K26 §1: at most three ghost chips.
  return `<div class="chips-wrap">
    <span class="chips-label">${esc(L("quick_try"))}</span>
    <div id="dynamic-chips" class="chips">
      ${items.slice(0, MAX_GHOST_CHIPS).map((it) => `<button class="prompt-chip" data-act="quick" data-text="${esc(it.utterance)}">${esc(it.label)}</button>`).join("")}
    </div>
  </div>`;
}

function pendingCard(s: Session): string {
  const p = s.pending;
  if (!p) return "";
  if (pendingExpired(p, Date.now())) {
    // K17 §4.2: the card stays, says why, and offers to hear it again.
    return `<div class="action-card enter" role="status">
      <p class="action-prompt">${esc(L("samay_khatam"))}</p>
      <div class="pair"><button class="btn-confirm yes" data-act="retry">${esc(L("dobara_bolein"))}</button></div>
    </div>`;
  }
  if (p.kind === "confirm") {
    const w = p.write;
    const xray = w.kind === "sale"
      ? `sale · ${w.credit ? "udhaar" : "cash"} · ${w.totalPaise} paise (${money(w.totalPaise)}) · ${w.lines.map((l) => `${l.qty} ${l.unit} ${l.itemName} [${l.taxRatePercent === null ? "tax not set" : `${l.taxRatePercent}% GST`}]`).join(", ")}`
      : w.kind === "payment"
        ? `payment · ${w.customerName} · ${w.amountPaise} paise (${money(w.amountPaise)})`
        : `reversal · ${w.label} · ${w.amountPaise} paise`;
    let limitBanner = "";
    if (w.kind === "sale" && w.credit && w.customerId) {
      const rule = saved.creditRules?.[w.customerId];
      const chk = checkCreditLimit(s.ledger, w.customerId, w.totalPaise, rule, nowCtx().now);
      if (chk.status !== "ok") {
        limitBanner = `<p class="credit-guardrail ${chk.status}">⚠ Credit Guardrail: Projected due ${esc(money(chk.projectedBalancePaise))}${chk.limitPaise !== null ? ` / limit ${esc(money(chk.limitPaise))}` : ""}${chk.oldestOverdueDays > 0 ? ` · oldest unpaid ${chk.oldestOverdueDays}d` : ""}</p>`;
      }
    }
    return `<div class="action-card readback enter" role="alertdialog" aria-labelledby="rb">
      <div class="action-head"><span class="dot"></span><h2 id="rb">${esc(L("readback_title"))}</h2></div>
      ${limitBanner}
      <p class="readback-text">${esc(p.prompt)}</p>
      <details class="xray-box"><summary>${esc(L("xray_title"))}</summary><code>${esc(xray)}</code></details>
      <div class="pair">
        <button class="btn-confirm yes" data-act="yes">${ICO.check}<span>${esc(L("haan"))}</span></button>
        <button class="btn-confirm no" data-act="no">${ICO.x}<span>${esc(L("nahi"))}</span></button>
      </div>
    </div>`;
  }
  if (p.kind === "ask_credit") {
    return `<div class="action-card enter">
      <p class="action-prompt">${esc(p.prompt)}</p>
      <div class="pair">
        <button class="btn-confirm yes" data-act="quick" data-text="udhaar">${esc(L("udhaar_label"))}</button>
        <button class="btn-confirm sec" data-act="quick" data-text="cash">${esc(L("cash_label"))}</button>
      </div>
      <button class="link-btn" data-act="quick" data-text="cancel">${esc(L("cancel_action"))}</button>
    </div>`;
  }
  if (p.kind === "new_item") {
    const similar = similarItemNames(p.draft.itemName, s.items)
      .map((name) => `<button class="pick-btn" data-act="quick" data-text="${esc(name)}"><strong>${esc(name)}</strong></button>`).join("");
    return `<div class="action-card enter">
      <p class="action-prompt">${esc(p.prompt)}</p>
      ${similar ? `<div class="pick-list">${similar}</div>` : ""}
      <div class="pair">
        <button class="btn-confirm yes" data-act="yes">${ICO.check}<span>${esc(L("haan"))}</span></button>
        <button class="btn-confirm no" data-act="no">${ICO.x}<span>${esc(L("nahi"))}</span></button>
      </div>
      <button class="link-btn" data-act="quick" data-text="cancel">${esc(L("cancel_action"))}</button>
    </div>`;
  }
  if (p.kind === "new_customer") {
    return `<div class="action-card enter">
      <p class="action-prompt">${esc(p.prompt)}</p>
      <div class="pair">
        <button class="btn-confirm yes" data-act="yes">${ICO.check}<span>${esc(L("haan"))}</span></button>
        <button class="btn-confirm no" data-act="no">${ICO.x}<span>${esc(L("nahi"))}</span></button>
      </div>
    </div>`;
  }
  if (p.kind === "pick_customer") {
    const btns = p.candidates.map((cid, idx) => {
      const c = s.customers.find((x) => x.id === cid);
      if (!c) return "";
      const meta = [c.lastVisit, c.phoneLast4 ? `···${c.phoneLast4}` : null].filter(Boolean).join(" · ");
      return `<button class="pick-btn" data-act="quick" data-text="${idx + 1}"><strong>${esc(c.name)}</strong>${meta ? `<span>${esc(meta)}</span>` : ""}</button>`;
    }).join("");
    return `<div class="action-card enter">
      <p class="action-prompt">${esc(p.prompt)}</p>
      <div class="pick-list">${btns}</div>
      <button class="link-btn" data-act="quick" data-text="cancel">${esc(L("cancel_action"))}</button>
    </div>`;
  }
  if (p.kind === "ask_unit") {
    return `<div class="action-card enter">
      <p class="action-prompt">${esc(p.prompt)}</p>
      <div class="pair">
        <button class="btn-confirm yes" data-act="yes">${esc(p.usual)} (${esc(L("haan"))})</button>
        <button class="btn-confirm no" data-act="quick" data-text="cancel">${esc(L("cancel_action"))}</button>
      </div>
    </div>`;
  }
  return `<div class="action-card enter">
    <p class="action-prompt">${esc(p.prompt)}</p>
    <button class="link-btn" data-act="quick" data-text="cancel">${esc(L("cancel_action"))}</button>
  </div>`;
}

/** The Voice-First Conversational AI Stage (shared on Home & Talk). */
function voiceAgentStage(s: Session): string {
  const lastApp = [...ui.lines].reverse().find((l) => l.who === "app") ?? null;
  const lastYou = [...ui.lines].reverse().find((l) => l.who === "you") ?? null;
  const phase = orbPhase(voice.phase);
  const waving = phase === "listening" || phase === "speaking" || phase === "understanding";
  const orbInner = waving
    ? `<span class="orb-wave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>`
    : ICO.mic;
  const statusText = {
    off: L("orb_tap_to_speak"),
    listening: L("orb_listening"),
    understanding: L("orb_understanding"),
    speaking: L("speaking"),
    error: L("orb_error_recover"),
  }[phase];
  const quiet = ui.listening || ui.speaking || ui.ttsState === "loading" || !!s.pending;

  return `<div class="voice-hero enter">
    <div class="orb-stage">
      <span id="orb-status" class="orb-status${ui.listening ? " is-live" : ""}">${esc(statusText)}</span>
      <button id="voice-orb" class="orb-btn orb-${phase}${ui.listening ? " is-listening" : ""}${ui.speaking || ui.ttsState === "loading" ? " is-speaking" : ""}" data-act="mic" aria-label="${esc(L("mic"))}">
        ${orbInner}
      </button>
      ${lastApp
        ? `<div class="live-caption" aria-live="polite">${replyCardHtml(lastApp.text)}</div>`
        : `<p class="caption-sub">${esc(L("mic"))} — ${esc(L("type_placeholder"))}</p>`}
      <button id="stop-voice-btn" class="mini-pill stop" data-act="stop-voice" ${ui.speaking || ui.ttsState === "loading" ? "" : "hidden"}>${ICO.x}<span>${esc(L("stop_voice"))}</span></button>
    </div>
    ${lastYou ? `<div class="you-strip"><span class="you-tag">${esc(L("you_said"))}</span><span class="you-text">${esc(lastYou.text)}</span></div>` : ""}
    ${pendingCard(s)}
    ${notice()}
    <div class="thumb-dock">
      ${quiet ? "" : promptChips()}
      <button class="icon-btn type-toggle" data-act="type-toggle" aria-expanded="${ui.typeOpen}" aria-label="${esc(L("type_toggle"))}">⌨</button>
    </div>
  </div>`;
}

function sideNav(active: View["name"]): string {
  const navItems: [View["name"], LabelKey, string][] = [
    ["home", "back_home", ICO.home],
    ["khata", "btn_khata", ICO.khata],
    ["bills", "btn_bill", ICO.bill],
    ["today", "btn_today", ICO.chart],
    ["ca", "btn_ca", ICO.ca],
    ["setup", "btn_setup", ICO.gear],
  ];
  const navActive = active === "customer" ? "khata" : active === "bill" ? "bills" : active;
  return `<nav class="rail" aria-label="Navigation">
    <div class="rail-brand">
      <span class="brand-mark" aria-hidden="true">ले</span>
      <div class="title-wrap">
        <strong class="brand-word">${esc(L("home_title"))}</strong>
        ${saved.profile ? `<span class="shop-sub">${esc(saved.profile.name)}</span>` : ""}
      </div>
    </div>
    ${navItems.map(([to, k, ico]) =>
      `<button class="rail-btn${navActive === to ? " is-active" : ""}" data-act="go" data-to="${to}">${ico}<span>${esc(L(k))}</span></button>`).join("")}
  </nav>`;
}

/** K15 §A / K21 §3: closes paid-claimed reminders, then computes the intelligence snapshot for this moment. Shared by Home and Today. */
function intelNow(): { nowIso: string; snap: IntelSnapshot | null } {
  const nowIso = nowCtx().now;
  const closedReminders = autoCloseSaved(saved, nowIso);
  if (closedReminders) { saved = closedReminders; persist(); }
  return { nowIso, snap: computeIntel(saved, nowIso) };
}

/** Home is voice first: the orb, one risk line, today's total and who owes. Insights live on Today. */
function homeView(s: Session): string {
  const top = owedRows(s, 5);
  const owed = top.length === 0
    ? `<p class="empty-note">${esc(L("none_owes"))}</p>`
    : `<ul class="ledger-list">${top.map((r) => `<li><button class="ledger-row" data-act="customer" data-id="${esc(r.customer.id)}"><span class="row-name">${esc(r.customer.name)}</span><span class="badge due">${esc(balanceText(r.balance))}</span></button></li>`).join("")}</ul>`;
  const today = daySummary(s.ledger, dayKeyOf(nowCtx()));
  const { snap } = intelNow();

  return `<section class="workspace-grid">
    ${voiceAgentStage(s)}
    ${snap ? pulseHtml(pulseFor(snap, snap.names, s.lang)) : ""}
    <div class="side-summary enter">
      <div class="kpi-strip">
        <div class="kpi-card featured">
          <div>
            <span class="metric-label">${esc(L("today_total"))}</span>
            <strong class="metric-val">${money(today.net)}</strong>
          </div>
          <div class="metric-sub">
            <span>${esc(L("credit_sales"))}: ${money(today.creditSalesPaise)}</span>
            <span>${esc(L("payments"))}: ${money(today.paymentsPaise)}</span>
          </div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-head">
          <h2>${esc(L("who_owes"))}</h2>
          <button class="link-btn" data-act="go" data-to="khata">${esc(L("btn_khata"))} →</button>
        </div>
        ${owed}
      </div>
    </div>
  </section>`;
}

/** K26 §1: the quiet browse strip under the topbar. Text tabs only, so it works without voice. */
const TAB_LABEL: Record<BrowseTab, LabelKey> = { khata: "btn_khata", bills: "btn_bill", today: "btn_today" };
/** K26 §2: browsed views keep voice one tap away (56px mini-orb and [⌨]). A waiting read-back shows as a bottom sheet. */
function floatingDock(s: Session): string {
  const phase = orbPhase(voice.phase);
  const waving = phase === "listening" || phase === "speaking" || phase === "understanding";
  const sheet = s.pending && !ui.typeOpen ? `<div class="pending-sheet">${pendingCard(s)}</div>` : "";
  return `${sheet}<div class="mini-dock">
    <button class="mini-orb orb-${phase}" data-act="mic" aria-label="${esc(L("mic"))}">${waving ? `<span class="orb-wave" aria-hidden="true"><i></i><i></i><i></i></span>` : ICO.mic}</button>
    <button class="icon-btn type-toggle" data-act="type-toggle" aria-expanded="${ui.typeOpen}" aria-label="${esc(L("type_toggle"))}">⌨</button>
  </div>`;
}

function browseStrip(view: View["name"]): string {
  const active = activeBrowseTab(view);
  const tabs = BROWSE_TABS.map((t) => `<button class="browse-tab${active === t ? " is-active" : ""}" data-act="go" data-to="${t}"${active === t ? ` aria-current="page"` : ""}>${esc(L(TAB_LABEL[t]))}</button>`).join("");
  const caBtn = `<button class="browse-tab${view === "ca" ? " is-active" : ""}" data-act="go" data-to="ca"${view === "ca" ? ` aria-current="page"` : ""}>${esc(L("btn_ca"))}</button>`;
  return `<nav class="browse-strip" aria-label="${esc(L("btn_khata"))}">${tabs}${caBtn}</nav>`;
}

function talkView(s: Session): string {
  return `<section class="panel-stack">${voiceAgentStage(s)}</section>`;
}

/** K17 §2.4: the khata list after the filter chip and the search. Sorted by balance due. */
function khataList(s: Session): { customer: Customer; balance: number }[] {
  return khataFilter(withLedgerVisit(s.customers, s.ledger.entries), (id) => balance(s.ledger, id), ui.chip, ui.query, dayKeyOf(nowCtx()));
}

function khataRows(s: Session): string {
  return khataList(s).map(({ customer: c, balance: b }) =>
    `<li><button class="ledger-row" data-act="customer" data-id="${esc(c.id)}"><span class="row-name">${esc(c.name)}</span><span class="badge ${b > 0 ? "due" : b < 0 ? "adv" : "zero"}">${esc(balanceText(b))}</span>${b > 0 ? `<small class="row-sub">${esc(lastPaidText(s, c.id))}</small>` : ""}</button></li>`).join("");
}

/** K17 §2.5: "last payment: N din pehle", from the ledger only. */
function lastPaidText(s: Session, customerId: string): string {
  const days = daysSinceLastPayment(s.ledger.entries, customerId, nowCtx().now);
  return days === null ? L("no_payment_yet") : L("last_paid").replace("{n}", String(days));
}

/** K17 §2.2: the name already exists. The user picks the existing khata, or a separate one by an explicit tap. */
function dupHtml(s: Session): string {
  if (!ui.dup) return "";
  const existing = s.customers.find((c) => c.id === ui.dup?.existingId);
  return `<div class="panel panel-stack" role="status">
      <p>${esc(L("dup_name"))}${existing ? ` — <strong>${esc(existing.name)}</strong>` : ""}</p>
      <div class="pair">
        <button class="btn-primary" data-act="dup-open" data-id="${esc(ui.dup.existingId)}">${esc(L("dup_open"))}</button>
        <button class="btn-secondary" data-act="dup-new">${esc(L("dup_new"))}</button>
      </div>
    </div>`;
}

/** The list, or one sentence and one button when it is empty (K17 §3.4). Also redrawn on each search keystroke. */
function khataBodyHtml(s: Session): string {
  if (khataList(s).length === 0) {
    return emptyState(ui.query.trim() ? L("empty_search") : L("empty_khata"),
      `<button class="btn-primary" data-act="toggle-new">${esc(L("new_customer"))}</button>`);
  }
  return `<ul class="ledger-list" id="rows">${khataRows(s)}</ul>`;
}

const CHIP_LABEL: Record<KhataChip, LabelKey> = { all: "chip_all", due: "chip_due", adv: "chip_adv", today: "chip_today" };

function emptyState(text: string, action: string): string {
  return `<div class="empty-state"><p>${esc(text)}</p>${action}</div>`;
}

function screenSpeakBtn(): string {
  if (!ttsSupported() || !ui.voiceOut) return "";
  return `<button type="button" class="mini-pill" data-act="speak">${ICO.volOn}<span>${esc(L("briefing_sunao"))}</span></button>`;
}

function khataView(s: Session): string {
  const chips = (Object.keys(CHIP_LABEL) as KhataChip[]).map((k) =>
    `<button class="chip-btn" data-act="khata-chip" data-chip="${k}" aria-pressed="${ui.chip === k}">${esc(L(CHIP_LABEL[k]))}</button>`).join("");
  return `<section class="panel-stack enter">
    ${notice()}
    ${dupHtml(s)}
    <div class="toolbar">
      <label class="sr" for="search">${esc(L("search"))}</label>
      <input id="search" type="search" placeholder="${esc(L("search"))}" value="${esc(ui.query)}" autocomplete="off">
      ${screenSpeakBtn()}
      <button class="btn-primary" data-act="toggle-new" aria-expanded="${ui.newOpen}">${esc(L("new_customer"))}</button>
    </div>
    <div class="chip-row" role="group">${chips}</div>
    ${ui.newOpen ? `<form class="inline-form panel" data-form="newcust">
      <label class="sr" for="newname">${esc(L("new_customer_name"))}</label>
      <input id="newname" name="name" autocomplete="off" placeholder="${esc(L("new_customer_name"))}" required>
      <button class="btn-primary" type="submit">${esc(L("save"))}</button>
    </form>` : ""}
    <div class="panel" id="khata-body">${khataBodyHtml(s)}</div>
  </section>`;
}

function customerView(s: Session, id: string): string {
  const c = s.customers.find((x) => x.id === id);
  if (!c) return `<section class="panel"><p class="empty-note">—</p></section>`;
  const b = balance(s.ledger, c.id);
  const reversed = new Set(s.ledger.entries.flatMap((e) => (e.reversesEntryId ? [e.reversesEntryId] : [])));
  const billByEntry = new Map(s.ledger.bills.map((bl) => [bl.entryId, bl]));
  const mine = s.ledger.entries.filter((e) => e.customerId === c.id).slice().reverse();
  const runBal = runningBalances(s.ledger.entries, c.id);
  const entries = mine.length === 0
    ? `<p class="empty-note">${esc(L("no_entries"))}</p>`
    : `<ul class="entries">${mine.map((e) => entryRow(e, reversed, billByEntry, s, c, runBal.get(e.id))).join("")}</ul>`;
  const aging = computeCustomerAging(s.ledger, c.id, nowCtx().now);
  const rule = saved.creditRules?.[c.id];
  const creditCheck = checkCreditLimit(s.ledger, c.id, 0, rule, nowCtx().now);
  const limitRupeesVal = rule?.creditLimitPaise !== null && rule?.creditLimitPaise !== undefined ? String(Math.round(rule.creditLimitPaise / 100)) : "";
  const maxDaysVal = rule?.maxOverdueDays !== null && rule?.maxOverdueDays !== undefined ? String(rule.maxOverdueDays) : "";
  return `<section class="panel-stack enter">
    ${notice()}
    <div class="panel panel-stack">
      <div class="panel-head">
        <div>
          <span class="metric-label">${esc(c.name)}</span>
          <strong class="metric-val ${b > 0 ? "due-text" : b < 0 ? "adv-text" : ""}">${esc(balanceText(b))}</strong>
          ${creditCheck.status !== "ok" ? `<div class="credit-guardrail ${creditCheck.status}">⚠ ${creditCheck.reasons.includes("limit_exceeded") ? "Over Credit Limit" : creditCheck.reasons.includes("overdue_days_exceeded") ? `Overdue ${creditCheck.oldestOverdueDays}d` : "Near Credit Limit"}</div>` : ""}
        </div>
        ${screenSpeakBtn()}
      </div>
      <div class="aging-strip">
        <span>0–30d: <strong>${esc(money(aging.current0to30))}</strong></span>
        <span>31–60d: <strong>${esc(money(aging.days31to60))}</strong></span>
        <span>61–90d: <strong>${esc(money(aging.days61to90))}</strong></span>
        <span>90+d: <strong>${esc(money(aging.days90Plus))}</strong></span>
      </div>
      <div class="pair">
        <button class="btn-primary" data-act="prefill" data-text="${esc(c.name)} ne ">${esc(L("payment_btn"))}</button>
        <button class="btn-secondary" data-act="prefill" data-text="${esc(c.name)} ko ">${esc(L("bill_btn"))}</button>
        <button class="btn-secondary" data-act="wa-statement" data-id="${esc(c.id)}">${esc(L("statement_btn"))}</button>
        <button class="btn-secondary" data-act="cust-statement-pdf" data-id="${esc(c.id)}">Statement PDF</button>
      </div>
      ${b > 0 ? `<div class="wa-row">
        <button class="btn-secondary" data-act="wa-remind" data-id="${esc(c.id)}">${esc(L("wa_remind"))}</button>
        <span class="consent-pill">${c.phoneLast4 ? `Consent ···${esc(c.phoneLast4)}` : "No number stored (L7)"}</span>
      </div>` : ""}
    </div>
    <div class="panel panel-stack">
      <h3>Credit Limit Guardrail</h3>
      <form class="inline-form" data-form="credit-limit" data-id="${esc(c.id)}">
        <input name="limitRupees" type="number" min="0" placeholder="Limit ₹ (e.g. 15000)" value="${esc(limitRupeesVal)}">
        <input name="maxDays" type="number" min="0" placeholder="Max overdue days (e.g. 30)" value="${esc(maxDaysVal)}">
        <button class="btn-primary" type="submit">${esc(L("save"))}</button>
      </form>
    </div>
    ${customerEditHtml(s, c)}
    <div class="panel"><h2>${esc(L("entries"))}</h2>${entries}</div>
  </section>`;
}

/** K17 §2.1 and §2.3: rename (keeps the id, adds the old name as an alias) and the phone with its consent tick. */
function customerEditHtml(s: Session, c: Customer): string {
  const phone = phoneOf(saved.customerRecords ?? [], c.id);
  const renameBlock = ui.renameOpen
    ? `<form class="inline-form" data-form="rename" data-id="${esc(c.id)}">
        <label class="sr" for="cust-name">${esc(L("new_customer_name"))}</label>
        <input id="cust-name" name="name" value="${esc(c.name)}" autocomplete="off" required>
        <button class="btn-primary" type="submit">${esc(L("save"))}</button>
      </form>`
    : `<button class="btn-secondary" data-act="rename-open">${esc(L("rename_btn"))}</button>`;
  const phoneRow = phone
    ? `<p class="phone-row"><span>${esc(L("phone_label"))} ···${esc(phone.last4)}</span>
        <button class="link-btn" data-act="phone-remove" data-id="${esc(c.id)}">${esc(L("phone_remove"))}</button></p>`
    : `<p class="empty-note">${esc(L("phone_none"))}</p>`;
  const phoneForm = `<form class="inline-form" data-form="phone" data-id="${esc(c.id)}">
      <label class="sr" for="cust-phone">${esc(L("phone_label"))}</label>
      <input id="cust-phone" name="phone" type="tel" inputmode="tel" autocomplete="off" placeholder="${esc(L("phone_label"))}" required>
      <label class="check-row"><input type="checkbox" name="consent" required> <span>${esc(L("phone_consent"))}</span></label>
      <button class="btn-primary" type="submit">${esc(L("save"))}</button>
    </form>`;
  return `<div class="panel panel-stack">${renameBlock}${phoneRow}${phoneForm}</div>`;
}

function localActor(): Actor {
  return { memberId: "owner", shopId: saved.session?.shop.id ?? "", role: "owner" };
}

function renameCustomer(customerId: string, raw: string): void {
  const s = saved.session;
  const c = s?.customers.find((x) => x.id === customerId);
  if (!s || !c) return;
  const out = renameOutcome(c, raw);
  if (out.kind === "empty") { say(L("need_name"), "error"); render(); return; }
  ui.renameOpen = false;
  if (out.kind === "same") { render(); return; }
  saved = {
    ...saved,
    customerRecords: upsertRecord(saved.customerRecords ?? [], localActor().shopId, out.customer),
    session: { ...s, customers: s.customers.map((x) => (x.id === c.id ? out.customer : x)) },
  };
  persist();
  say(L("rename_done"));
  render();
}

function savePhoneFor(customerId: string, raw: string, consent: boolean): void {
  const s = saved.session;
  const c = s?.customers.find((x) => x.id === customerId);
  if (!s || !c) return;
  const out = savePhoneOutcome(localActor(), saved.customerRecords ?? [], c, raw, consent, nowCtx().now);
  if (out.kind === "blocked") {
    say(L(out.reason === "bad_phone" ? "phone_bad" : "phone_need_consent"), "error");
    render();
    return;
  }
  saved = {
    ...saved,
    customerRecords: out.records,
    session: { ...s, customers: s.customers.map((x) => (x.id === c.id ? { ...x, phoneLast4: out.phoneLast4 } : x)) },
  };
  persist();
  say(L("phone_saved"));
  render();
}

function removePhone(customerId: string): void {
  const s = saved.session;
  if (!s) return;
  saved = {
    ...saved,
    customerRecords: removePhoneFromRecords(saved.customerRecords ?? [], customerId),
    session: { ...s, customers: s.customers.map((x) => (x.id === customerId ? { ...x, phoneLast4: null } : x)) },
  };
  persist();
  say(L("phone_none"));
  render();
}

function entryRow(e: StoredEntry, reversed: Set<string>, billByEntry: Map<string, Bill>, s: Session, c: { id: string; name: string }, bal?: number): string {
  const KIND: Record<string, string> = { credit_sale: "udhaar", cash_sale: "cash", payment: "payment", reversal: "ulta" };
  const kind = KIND[e.kind] ?? e.kind;
  const sign = e.amountPaise < 0 ? "−" : e.kind === "reversal" ? "" : "+";
  const when = e.createdAt.slice(0, 10);
  const bill = billByEntry.get(e.id);
  const isReversed = reversed.has(e.id);
  let action = "";
  if (bill) {
    action = `<button class="link-btn" data-act="bill" data-id="${esc(bill.id)}">${esc(bill.number)} →</button>`;
  } else if (MONEY_KINDS.has(e.kind) && !isReversed) {
    if (ui.confirm === `rev:${e.id}`) {
      const after = balance(s.ledger, c.id) - e.amountPaise;
      action = `<div class="danger-box"><p>${esc(money(Math.abs(e.amountPaise)))} — ${esc(L("reverse_note"))} (${esc(balanceText(after))})</p>
        <div class="pair">
          <button class="btn-danger" data-act="rev-do" data-id="${esc(e.id)}">${esc(L("reverse_confirm"))}</button>
          <button class="btn-secondary" data-act="rev-cancel">${esc(L("back"))}</button>
        </div></div>`;
    } else {
      action = `<button class="link-btn" data-act="rev-ask" data-id="${esc(e.id)}">${esc(L("reverse"))}</button>`;
    }
  }
  return `<li class="entry${isReversed ? " void" : ""}">
    <div class="entry-top">
      <div><span class="entry-kind">${esc(kind)}</span> <span class="entry-when">${esc(when)}</span></div>
      <div class="entry-amt">${sign}${esc(money(Math.abs(e.amountPaise)))}${isReversed ? ` · ${esc(L("cancelled"))}` : ""}</div>
    </div>
    ${bal === undefined ? "" : `<div class="entry-bal">${esc(balanceText(bal))}</div>`}
    ${action}
  </li>`;
}

function billsView(s: Session): string {
  if (s.ledger.bills.length === 0) return `<section class="panel">${emptyState(L("empty_bills"), saleButton())}</section>`;
  const rows = s.ledger.bills.slice().reverse().map((b) => {
    const cust = s.customers.find((c) => c.id === b.customerId)?.name ?? "Cash";
    return `<li><button class="ledger-row" data-act="bill" data-id="${esc(b.id)}">
      <span class="row-name">${esc(b.number)} <small>${esc(cust)}</small></span>
      <span class="badge ${b.status === "cancelled" ? "zero" : "due"}">${esc(money(b.totalPaise))}${b.status === "cancelled" ? ` · ${esc(L("cancelled"))}` : ""}</span>
    </button></li>`;
  }).join("");
  return `<section class="panel enter">
    <div class="panel-head"><h2>${esc(L("bills_today"))} (${s.ledger.bills.length})</h2>${screenSpeakBtn()}</div>
    <ul class="ledger-list">${rows}</ul>
  </section>`;
}

function billView(s: Session, id: string): string {
  const bill = s.ledger.bills.find((b) => b.id === id);
  const profile = saved.profile;
  if (!bill || !profile) return `<section class="panel"><p class="empty-note">—</p></section>`;
  const regime = regimeOf(s.shop.taxStatus);
  const doc = billDocumentFor(s, profile, bill);
  const text = billText(s, profile, bill);
  const cancelForm = ui.confirm === `cancel:${bill.id}`
    ? `<form class="danger-box" data-form="cancel" data-id="${esc(bill.id)}">
         <p>${esc(L("cancel_note"))}</p>
         <label class="sr" for="reason">${esc(L("reason"))}</label>
         <input id="reason" name="reason" required placeholder="${esc(L("reason"))}">
         <div class="pair">
           <button class="btn-danger" type="submit">${esc(L("cancel_confirm"))}</button>
           <button class="btn-secondary" type="button" data-act="rev-cancel">${esc(L("back"))}</button>
         </div>
       </form>`
    : "";
  const linesHtml = doc.lines.map((l) => `<tr>
    <td><strong>${esc(l.itemName)}</strong>${l.hsn ? `<small class="receipt-hsn">HSN ${esc(l.hsn)}</small>` : ""}</td>
    <td>${esc(l.qtyText)}</td>
    <td>${esc(l.rateText)}</td>
    <td class="num">${esc(money(l.linePaise))}</td>
  </tr>`).join("");
  const qrBlock = doc.upiLink && bill.status === "issued"
    ? `<div class="upi-qr-box">
         ${qrSvg(doc.upiLink, L("upi_scan"))}
         <div class="upi-qr-meta">
           <strong>${esc(L("upi_scan"))}</strong>
           ${doc.shop.upiId ? `<span class="upi-id">${esc(doc.shop.upiId)} · ${esc(money(doc.totals.totalPaise))}</span>` : ""}
           <a class="btn-secondary small" href="${esc(doc.upiLink)}">${esc(L("pay_upi"))}</a>
         </div>
       </div>`
    : "";
  const billKind = s.ledger.entries.find((e) => e.id === bill.entryId)?.kind;
  // K15 §1.1: doc.customerPhone is set only when consent was recorded (L8), so it is the consent check here.
  const waLink = bill.status === "issued" && doc.customerPhone
    ? whatsAppLink(doc.customerPhone, true, buildMessage("bill", {
      shopName: doc.shop.name, customerName: doc.customerName ?? undefined, billNumber: doc.number,
      totalPaise: doc.totals.totalPaise, upiLink: doc.upiLink,
    }, currentLang()))
    : null;
  const actionGroups = billActionGroups({ issued: bill.status === "issued", hasPhone: waLink !== null, hasUpi: doc.upiLink !== null && doc.upiLink !== "" });
  const hasGroup = (g: string) => actionGroups.some((x) => x.group === g);
  const heading = doc.shop.regime === "regular" && doc.gst.ready ? "TAX INVOICE" : "BILL / RECEIPT";
  const taxRows = doc.totals.taxPaise > 0
    ? `<div class="receipt-sub"><span>CGST + SGST</span><span>${esc(money(doc.totals.cgstPaise))} + ${esc(money(doc.totals.sgstPaise))}</span></div>`
    : "";
  return `<section class="panel-stack enter">
    ${notice()}
    ${hasTaxNotSet(bill, regime) ? `<p class="banner" role="note">${esc(L("tax_not_set"))}</p>` : ""}
    <article class="panel receipt-card${bill.status === "cancelled" ? " is-cancelled" : ""}">
      <header class="receipt-head">
        <div>
          <span class="receipt-kicker">${esc(heading)}</span>
          <h2 class="receipt-shop">${esc(doc.shop.name)}</h2>
          ${doc.shop.address ? `<p class="receipt-meta">${esc(doc.shop.address)}</p>` : ""}
          ${doc.shop.gstin ? `<p class="receipt-meta">GSTIN: ${esc(doc.shop.gstin)}</p>` : ""}
        </div>
        ${screenSpeakBtn()}
        <div class="receipt-num">
          <strong>${esc(doc.number)}</strong>
          <span>${esc(doc.dateText)} · ${esc(doc.timeText)}</span>
          ${bill.status === "cancelled" ? `<span class="stamp-cancelled">${esc(L("cancelled"))}</span>` : ""}
        </div>
      </header>
      ${doc.customerName ? `<p class="receipt-cust">${esc(billKind === "credit_sale" ? L("udhaar_label") : L("cash_label"))} · <strong>${esc(doc.customerName)}</strong></p>` : ""}
      <table class="receipt-table">
        <thead><tr><th>Item</th><th>Qty</th><th>Rate</th><th class="num">Amount</th></tr></thead>
        <tbody>${linesHtml}</tbody>
      </table>
      ${taxRows}
      <div class="receipt-total">
        <span>Total</span>
        <strong>${esc(money(doc.totals.totalPaise))}</strong>
      </div>
      <p class="receipt-words">${esc(doc.totalWords)}</p>
      ${qrBlock}
    </article>
    ${hasGroup("share") ? `<div class="action-group" data-group="share">
      <span class="group-label">${esc(L("group_share"))}</span>
      <div class="pair">
        <button class="btn-primary big" data-act="bill-pdf" data-id="${esc(bill.id)}">${esc(L("download_pdf"))}</button>
        <button class="btn-secondary big" data-act="share" data-id="${esc(bill.id)}">${esc(L("share"))}</button>
        <button class="btn-secondary big" data-act="copy-bill" data-id="${esc(bill.id)}">${esc(L("copy_bill"))}</button>
        ${waLink ? `<a class="btn-secondary big" href="${esc(waLink)}" target="_blank" rel="noopener">WhatsApp</a>` : ""}
      </div>
    </div>` : ""}
    ${hasGroup("pay") && doc.upiLink ? `<div class="action-group" data-group="pay">
      <span class="group-label">${esc(L("group_pay"))}</span>
      <div class="pair"><a class="btn-secondary big" href="${esc(doc.upiLink)}">${esc(L("pay_upi"))}</a></div>
    </div>` : ""}
    <details class="panel receipt-raw">
      <summary>${esc(L("raw_receipt"))}</summary>
      <pre class="billtext">${esc(text)}</pre>
    </details>
    ${hasGroup("cancel") && cancelForm === "" ? `<div class="action-group" data-group="cancel"><button class="btn-danger-outline" data-act="cancel-ask" data-id="${esc(bill.id)}">${esc(L("cancel_bill"))}</button></div>` : ""}
    ${cancelForm}
  </section>`;
}

function ledgerAuditHtml(s: Session): string {
  const issues = [
    ...checkLedger(s.ledger.entries, s.ledger.entries),
    ...s.ledger.bills.flatMap((b) => checkBill(b)),
    ...checkBillNumbers(s.ledger.bills.map((b) => b.number)),
    ...checkBills(s.ledger.bills, s.ledger.entries),
    ...checkSingleShop(s.ledger.entries.map((e) => e.shopId)),
  ];
  const entries = s.ledger.entries;
  const reversals = entries.filter((e) => e.kind === "reversal").length;
  const bills = s.ledger.bills;
  const seqRange = bills.length > 0 ? `${bills[0].number} → ${bills[bills.length - 1].number}` : "—";
  const allConfirmed = entries.every((e) => e.confirmedByUser);
  const recentJson = entries.slice(-3).reverse().map((e) => ({
    id: e.id, kind: e.kind, amountPaise: e.amountPaise, confirmedByUser: e.confirmedByUser,
    ...(e.reversesEntryId ? { reversesEntryId: e.reversesEntryId } : {}),
  }));
  return `<details class="panel audit-panel">
    <summary class="audit-summary">
      <span><strong>${esc(L("audit_title"))}</strong></span>
      <span class="badge ${issues.length === 0 ? "adv" : "due"}">${issues.length === 0 ? `✓ ${esc(L("audit_ok"))}` : `${issues.length} issues`}</span>
    </summary>
    <div class="audit-grid">
      <div class="audit-stat"><span>Integer Paise</span><strong>0 float errors</strong></div>
      <div class="audit-stat"><span>Append-Only Log</span><strong>${entries.length} entries · ${reversals} reversals</strong></div>
      <div class="audit-stat"><span>Gapless FY Bills</span><strong>${esc(seqRange)}</strong></div>
      <div class="audit-stat"><span>Read-Back Gate</span><strong>${allConfirmed ? "100% confirmed" : "Check pending"}</strong></div>
    </div>
    <pre class="audit-json">${esc(JSON.stringify(recentJson, null, 2))}</pre>
  </details>`;
}

function saleButton(): string {
  return `<button class="btn-primary" data-act="go" data-to="talk">${esc(L("sale_btn"))}</button>`;
}

/** K19 §5: yesterday's briefing lines in the session's language. A read: nothing is written. */
function briefingLines(s: Session): string[] {
  const b = buildBriefing(s.ledger, s.customers, s.items, nowCtx().now, "Asia/Kolkata");
  return renderBriefing(b, s.customers, s.lang);
}

/** K19 §5–§6: the briefing as text first; "Sunao" reads it aloud only when speech is on and supported. */
function briefingPanelHtml(s: Session): string {
  const speak = ttsSupported() && ui.voiceOut
    ? `<button class="mini-pill" data-act="briefing-speak">${ICO.volOn}<span>${esc(L("briefing_sunao"))}</span></button>`
    : "";
  return `<div class="panel briefing"><ol class="briefing-lines">${briefingLines(s).map((l) => `<li>${esc(l)}</li>`).join("")}</ol>${speak}</div>`;
}

function todayView(s: Session): string {
  const day = dayKeyOf(nowCtx());
  const sum = daySummary(s.ledger, day);
  const bills = s.ledger.bills.filter((b) => b.createdAt.slice(0, 10) === day);
  const rows = bills.length === 0
    ? emptyState(L("empty_today"), saleButton())
    : `<ul class="ledger-list">${bills.map((b) => `<li><button class="ledger-row" data-act="bill" data-id="${esc(b.id)}"><span class="row-name">${esc(b.number)}</span><span class="badge ${b.status === "cancelled" ? "zero" : ""}">${esc(money(b.totalPaise))}${b.status === "cancelled" ? ` · ${esc(L("cancelled"))}` : ""}</span></button></li>`).join("")}</ul>`;
  const kv = (k: LabelKey, v: number) => `<div class="kv"><span>${esc(L(k))}</span><strong>${esc(money(v))}</strong></div>`;
  // Insights moved off Home (voice-first): briefing, collections, cash radar, problems and advisor live here.
  const { nowIso, snap } = intelNow();
  const advice = ui.advisor ?? snap?.fallbackAdvice ?? null;
  return `<section class="panel-stack enter">
    ${briefingPanelHtml(s)}
    ${snap ? collectionsCardHtml(saved, nowIso, s.lang) : ""}
    ${snap ? cashRadarHtml(saved, snap, ui.payableFormOpen) : ""}
    ${snap ? problemListHtml(snap.detection, snap.names, s.lang) : ""}
    ${advice ? advisorCardHtml(advice, ui.advisorLoading) : ""}
    <div class="panel">${kv("cash_sales", sum.cashSalesPaise)}${kv("credit_sales", sum.creditSalesPaise)}${kv("payments", sum.paymentsPaise)}<hr class="hairline">${kv("net", sum.net)}</div>
    <div class="panel"><h2>${esc(L("bills_today"))}</h2>${rows}</div>
  </section>`;
}

function setupRowHtml(r: SetupRow, i: number): string {
  // K14 §2: GST % and HSN fields only exist for regular shops. Other shops never see them.
  const gst = ui.setupDraft.taxStatus === "regular";
  // Suggestion from the dated CBIC snapshot: shown with its source and date; used only if the owner ticks the box.
  const s = gst ? suggestTaxRate({ name: r.name, hsn: r.hsn }) : null;
  const suggestHtml = s ? `<label class="suggest">
      <input type="checkbox" name="item_suggest_ok"${r.confirmSuggestion ? " checked" : ""}>
      Suggested GST ${s.gstPercent}% (HSN ${esc(s.hsn)}, ${esc(s.description)}${s.condition ? `; applies only if ${esc(s.condition)}` : ""}).
      Source: <a href="${esc(s.sourceUrl)}" target="_blank" rel="noopener">CBIC notification</a>, read ${esc(s.readOn)}. Tick to confirm.
    </label>` : "";
  return `<div class="item-row" data-row="${i}">
    <input name="item_name" value="${esc(r.name)}" placeholder="${esc(L("item_name"))}" autocomplete="off">
    <select name="item_unit">${UNITS.map((u) => `<option value="${u}"${u === r.unit ? " selected" : ""}>${u}</option>`).join("")}</select>
    <input name="item_price" inputmode="decimal" value="${esc(r.price)}" placeholder="MRP ₹">
    ${gst ? `<input name="item_tax" inputmode="numeric" value="${esc(r.tax)}" placeholder="GST %">
    <input name="item_hsn" inputmode="numeric" value="${esc(r.hsn)}" placeholder="HSN">
    ${suggestHtml}` : ""}
    <button type="button" class="icon-btn sm" data-act="item-remove" data-i="${i}" aria-label="${esc(L("remove"))}">${ICO.x}</button>
  </div>`;
}

/** K14 §2: the file's rows, with problems marked. Tax and HSN are added only after the shopkeeper ticks the confirm box. */
function importPreviewHtml(p: NonNullable<Ui["importPreview"]>, status: TaxStatus): string {
  const regular = status === "regular";
  const rows = p.rows.map((r) => {
    const probs = r.problems.map((x) => esc(L(`prob_${x}` as LabelKey))).join(", ");
    const tax = regular ? `<span>${r.taxRatePercent === null ? "—" : `${r.taxRatePercent}%`}${r.hsn ? ` · HSN ${esc(r.hsn)}` : ""}</span>` : "";
    return `<li class="import-row${r.problems.length ? " is-bad" : ""}">
      <strong>${esc(r.name || `#${r.line}`)}</strong>
      <span>${esc(r.unit)}${r.mrpPaise !== null ? ` · ${money(r.mrpPaise)}` : ""}</span>${tax}
      ${probs ? `<span class="import-prob">${probs}</span>` : ""}
    </li>`;
  }).join("");
  const counts = L("import_counts").replace("{ready}", String(p.ready)).replace("{flagged}", String(p.flagged));
  return `<div class="panel import-preview" role="region" aria-label="${esc(L("import_preview_title"))}">
    <h3>${esc(L("import_preview_title"))}: ${esc(p.fileName)}</h3>
    ${p.rows.length === 0 ? `<p class="hint-note">${esc(L("import_none"))}</p>` : `<p class="hint-note">${esc(counts)}</p>
    <ul class="import-list">${rows}</ul>`}
    ${regular
      ? `<button type="button" class="chip-btn" data-act="import-tax" aria-pressed="${p.confirmTax}">${p.confirmTax ? "☑" : "☐"} ${esc(L("import_confirm_tax"))}</button>
         ${p.confirmTax ? "" : `<p class="hint-note">${esc(L("import_tax_later"))}</p>`}`
      : `<p class="hint-note">${esc(L("import_tax_hidden"))}</p>`}
    <div class="pair">
      <button type="button" class="btn-primary" data-act="import-go" ${p.ready === 0 ? "disabled" : ""}>${esc(L("import_go"))}</button>
      <button type="button" class="btn-secondary" data-act="import-cancel">${esc(L("cancel_action"))}</button>
    </div>
  </div>`;
}

/** Seamless 3-step first-run onboarding wizard: progress bar, 1 question per screen, 1-click demo data on every step, no account wall. */
function onboardingWizardView(): string {
  const step = ui.onbStep;
  const pct = Math.round((step / 3) * 100);
  const d = ui.setupDraft;
  const curLang = currentLang();

  let stepCard = "";
  if (step === 1) {
    stepCard = `<div class="onb-card enter">
      <h2 class="setup-heading">${esc(L("onb_q1"))}</h2>
      <p class="setup-sub">${esc(L("setup_subtitle"))}</p>
      <p class="hint-note" id="onb-preset-label">${esc(L("preset_pick"))}</p>
      <div class="onb-lang-grid" role="group" aria-labelledby="onb-preset-label" style="grid-template-columns:1fr">
        ${PRESET_CHOICES.map((p) =>
          `<button type="button" class="onb-lang-card" data-act="onb-preset" data-preset="${p.id}" aria-pressed="${p.id === ui.onbPreset}"><span>${esc(p.badge)}</span><small>${esc(p.subtitle)}</small></button>`).join("")}
      </div>
      <label class="sr" for="onb-shop">${esc(L("shop_name"))}</label>
      <input id="onb-shop" class="onb-input-lg" name="shop_name" required autofocus placeholder="e.g. Mehta Electricals & Hardware" value="${esc(d.shopName)}">
      <button type="button" class="btn-secondary" data-act="onb-demo-shop">${ICO.bolt}<span>${esc(L("onb_demo_shop"))}</span></button>
      <div class="onb-nav">
        <button type="button" class="btn-primary" data-act="onb-next">${esc(L("onb_next"))} →</button>
      </div>
    </div>`;
  } else if (step === 2) {
    stepCard = `<div class="onb-card enter">
      <h2 class="setup-heading">${esc(L("onb_q2"))}</h2>
      <p class="hint-note">${esc(L("mrp_hint"))}</p>
      <div class="upload-row">
        <label class="upload-label">
          ${ICO.upload}<span>${esc(L("upload_inventory"))}</span>
          <input id="inv-upload" type="file" accept=".csv,.json,.txt" hidden>
        </label>
        <button type="button" class="btn-secondary" data-act="load-starter">${ICO.bolt}<span>${esc(L("load_starter"))}</span></button>
      </div>
      ${ui.importPreview ? importPreviewHtml(ui.importPreview, "unregistered") : ""}
      ${ui.setupRows.length > 0 ? `<div class="items-box">
        <div class="items-head"><strong>${esc(L("items_title"))} (${ui.setupRows.length})</strong><button type="button" class="link-btn" data-act="item-add">${esc(L("add_item"))}</button></div>
        ${ui.setupRows.map(setupRowHtml).join("")}
      </div>` : ""}
      <div class="onb-nav">
        <button type="button" class="btn-secondary" data-act="onb-back">← ${esc(L("back"))}</button>
        <button type="button" class="btn-primary" data-act="onb-next">${esc(L("onb_next"))} →</button>
      </div>
    </div>`;
  } else {
    const langs: [Lang, string, string][] = [
      ["hi", "हिन्दी", "Swara Voice"],
      ["hinglish", "Hinglish", "Hindi + English"],
      ["en", "English", "Indian English"],
    ];
    stepCard = `<div class="onb-card enter">
      <h2 class="setup-heading">${esc(L("onb_q3"))}</h2>
      <div class="onb-lang-grid">
        ${langs.map(([code, labelText, sub]) =>
          `<button type="button" class="onb-lang-card" data-act="lang" data-lang="${code}" aria-pressed="${code === curLang}"><span>${labelText}</span><small>${sub}</small></button>`).join("")}
      </div>
      <button type="button" class="btn-secondary" data-act="onb-test-voice">${ICO.volOn}<span>${esc(L("onb_test_voice"))}</span></button>
      <div class="onb-nav">
        <button type="button" class="btn-secondary" data-act="onb-back">← ${esc(L("back"))}</button>
        <button type="submit" class="btn-primary">${esc(L("onb_start"))} →</button>
      </div>
    </div>`;
  }

  const phase = orbPhase(voice.phase);
  const waving = phase === "listening" || phase === "speaking" || phase === "understanding";
  const orbInner = waving
    ? `<span class="orb-wave" aria-hidden="true"><i></i><i></i><i></i></span>`
    : ICO.mic;
  const onbPrompt = onboardingPromptText(step, curLang);

  return `<section class="setup-shell panel-stack enter">
    <div class="onb-voice-bar">
      <button id="voice-orb" type="button" class="mini-orb orb-${phase}${ui.listening ? " is-listening" : ""}${ui.speaking || ui.ttsState === "loading" ? " is-speaking" : ""}" data-act="mic" aria-label="${esc(L("mic"))}">${orbInner}</button>
      <div class="onb-voice-copy">
        <span id="orb-status" class="orb-status${ui.listening ? " is-live" : ""}">${esc(ui.listening ? L("orb_listening") : L("orb_tap_to_speak"))}</span>
        <p class="onb-voice-prompt">${esc(onbPrompt)}</p>
      </div>
      <div class="onb-voice-btns">
        <button type="button" class="mini-pill" data-act="speak">${ICO.volOn}<span>${esc(L("briefing_sunao"))}</span></button>
        <button id="stop-voice-btn" type="button" class="mini-pill stop" data-act="stop-voice" ${ui.speaking || ui.ttsState === "loading" ? "" : "hidden"}>${ICO.x}<span>${esc(L("stop_voice"))}</span></button>
      </div>
    </div>
    <div class="onb-demo-bar">
      <span>${esc(L("onb_demo_banner"))}</span>
      <button type="button" class="btn-primary" data-act="onb-demo-full">${ICO.bolt}<span>${esc(L("onb_demo_full"))}</span></button>
    </div>
    <div class="onb-progress" role="progressbar" aria-valuenow="${step}" aria-valuemin="1" aria-valuemax="3">
      <div class="onb-progress-meta"><span>${esc(L("onb_step_of"))} ${step} / 3</span><span>${pct}%</span></div>
      <div class="onb-bar-track"><div class="onb-bar-fill" style="width:${pct}%"></div></div>
    </div>
    ${notice()}
    <form data-form="setup" class="panel-stack">${stepCard}</form>
  </section>`;
}

function setupView(s: Session | null): string {
  if (!s) return onboardingWizardView();
  const d = ui.setupDraft;
  const status = d.taxStatus;
  const showGstFields = status !== "unregistered";
  const opt = (v: TaxStatus, k: LabelKey) => `<option value="${v}"${status === v ? " selected" : ""}>${esc(L(k))}</option>`;
  return `<section class="setup-shell enter">
    ${notice()}
    <section class="setup-display" aria-label="${esc(L("lang_label"))}">
      ${displayControlsHtml()}
      ${presetSwitcherHtml(saved.businessType ?? "trader")}
    </section>
    <section class="voice-settings" aria-label="${esc(L("voice_settings"))}">
      <h2 class="setup-heading">${esc(L("voice_settings"))}</h2>
      <div class="voice-actions">
        <button type="button" class="mini-pill" data-act="toggle-voice" aria-pressed="${ui.voiceOut}">${ui.voiceOut ? ICO.volOn : ICO.volOff}<span>${esc(ui.voiceOut ? L("voice_on") : L("voice_off"))}</span></button>
        <button type="button" class="mini-pill" data-act="toggle-wispr" aria-pressed="${ui.wisprAutoSend}">${ICO.bolt}<span>${esc(L("auto_send"))}</span></button>
        <button type="button" class="mini-pill" data-act="toggle-continuous" aria-pressed="${ui.continuous}">${esc(L("continuous_mode"))}</button>
        <button type="button" class="mini-pill" data-act="demo-script">${esc(L("demo_script"))}</button>
      </div>
    </section>
    <form data-form="setup" class="panel-stack">
      <div class="voice-hero">
        <h2 class="setup-heading">${esc(L("setup_title"))}</h2>
        <p class="setup-sub">${esc(L("setup_subtitle"))}</p>
        <label class="field"><span>${esc(L("shop_name"))} *</span>
          <input name="shop_name" required autofocus placeholder="e.g. Mehta Electricals & Hardware" value="${esc(d.shopName)}">
        </label>
        <p class="hint-note">${esc(L("mrp_hint"))}</p>
        <div class="upload-row">
          <label class="upload-label">
            ${ICO.upload}<span>${esc(L("upload_inventory"))}</span>
            <input id="inv-upload" type="file" accept=".csv,.json,.txt" hidden>
          </label>
          <button type="button" class="btn-secondary" data-act="load-starter">${ICO.bolt}<span>${esc(L("load_starter"))}</span></button>
          <button type="button" class="btn-secondary" data-act="demo-gst">${esc(L("demo_gst"))}</button>
          <button type="button" class="btn-secondary" data-act="onb-demo-full">${esc(L("onb_demo_full"))}</button>
        </div>
        ${ui.importPreview ? importPreviewHtml(ui.importPreview, d.taxStatus) : ""}
        ${ui.setupRows.length > 0 ? `<div class="items-box">
          <div class="items-head"><strong>${esc(L("items_title"))} (${ui.setupRows.length})</strong><button type="button" class="link-btn" data-act="item-add">${esc(L("add_item"))}</button></div>
          ${ui.setupRows.map(setupRowHtml).join("")}
        </div>` : `<button type="button" class="link-btn" data-act="item-add">${esc(L("add_item"))}</button>`}
        <button class="btn-primary big" type="submit">${esc(L("setup_save"))} →</button>
      </div>

      <details class="panel accordion" ${ui.setupOptionalOpen || showGstFields ? "open" : ""}>
        <summary>${esc(L("optional_details"))}</summary>
        <div class="opt-grid">
          <label class="field"><span>${esc(L("tax_status"))}</span><select id="tax-status-select" name="tax_status">${opt("unregistered", "tax_unregistered")}${opt("composition", "tax_composition")}${opt("regular", "tax_regular")}</select></label>
          ${showGstFields ? `<label class="field"><span>${esc(L("gstin"))}</span><input name="gstin" autocapitalize="characters" value="${esc(d.gstin)}"></label>
          <label class="field"><span>${esc(L("state_code"))}</span><input name="state_code" inputmode="numeric" value="${esc(d.stateCode)}"></label>` : ""}
          <label class="field"><span>${esc(L("upi_id"))}</span><input name="upi_id" autocomplete="off" value="${esc(d.upiId)}"></label>
          <label class="field"><span>${esc(L("prefix"))}</span><input name="prefix" value="${esc(d.prefix)}"></label>
          <label class="field"><span>${esc(L("shop_phone"))}</span><input name="shop_phone" inputmode="tel" value="${esc(d.phone)}"></label>
          <label class="field span2"><span>${esc(L("address"))}</span><input name="address" value="${esc(d.address)}"></label>
        </div>
      </details>
    </form>
    <div class="pair">
      <button class="link-btn" type="button" data-act="backup">${esc(L("backup_btn"))}</button>
      <button class="link-btn" type="button" data-act="reset-shop">${esc(currentLang() === "hi" ? "नई दुकान शुरू करें" : "New Shop / Reset")}</button>
    </div>
  </section>`;
}

const TITLES: Record<View["name"], LabelKey> = {
  home: "home_title", talk: "talk_title", khata: "btn_khata", customer: "btn_khata",
  bills: "bills_title", bill: "bills_title", setup: "setup_title", today: "today_title", ca: "ca_title",
};

function caSnapshotNow(s: Session) {
  const followupPlan = buildFollowupPlan({
    shopName: saved.profile?.name ?? s.shop.id,
    upiId: saved.profile?.upiId ?? null,
    ledger: s.ledger,
    customers: s.customers,
    collections: saved.reminders ?? { events: [] },
    creditRules: saved.creditRules ?? {},
    nowIso: nowCtx().now,
    lang: s.lang,
  });
  return buildCaSnapshot({
    session: s,
    shopName: saved.profile?.name ?? s.shop.id,
    regime: regimeOf(s.shop.taxStatus),
    purchases: saved.purchases ?? [],
    commitments: saved.commitments ?? { events: [] },
    cashOnHand: saved.cashOnHand ?? null,
    creditRules: saved.creditRules ?? {},
    nowIso: nowCtx().now,
    reconciliation: ui.reconciliation,
    inboxSummary: summarizeInboxBatch(ui.inboxItems),
    followupPlan,
  });
}

function caView(s: Session): string {
  const snapshot = caSnapshotNow(s);
  return `<section class="panel-stack enter">
    ${notice()}
    ${caDashboardHtml({
      snapshot,
      purchases: saved.purchases ?? [],
      reconciliation: ui.reconciliation,
      inboxItems: ui.inboxItems,
      chatHistory: ui.caChat,
      chatBusy: ui.caChatBusy,
      purchaseFormOpen: ui.caPurFormOpen,
      lang: s.lang,
    })}
  </section>`;
}

function siteFooter(): string {
  const lang = currentLang();
  const tips = lang === "hi"
    ? "टिप्स: किसी भी पेज पर माइक दबाएँ, या बिना बॉक्स चुने सीधे बोलेंं / टाइप करें — अपने आप इनपुट ले लेता है।"
    : lang === "en"
      ? "Tips: Tap the mic on any page, or start speaking or typing anywhere without clicking a text box — input is captured automatically."
      : "Tips: Kisi bhi page par mic dabayein, ya text box click kiye bina seedha bolein / type karein — input apne aap le leta hai.";
  return `<footer class="site-footer">
    <p class="footer-tips">${esc(tips)}</p>
    <div class="footer-links">
      <a href="https://github.com/aayushhzz/lekhni" target="_blank" rel="noopener noreferrer">GitHub</a>
      <span aria-hidden="true">·</span>
      <a href="https://youtu.be/iWxXVxmbZN4" target="_blank" rel="noopener noreferrer">Demo Video</a>
      <span aria-hidden="true">·</span>
      <span>No API keys needed</span>
    </div>
  </footer>`;
}

function render(): void {
  const app = document.getElementById("app");
  if (!app) return;
  const s = saved.session;
  const v = ui.view;
  if (!s && v.name !== "setup") ui.view = { name: "setup" };
  const cur = ui.view;
  const back = cur.name !== "home" && !(cur.name === "setup" && !s);
  const title = cur.name === "customer" && s ? (s.customers.find((c) => c.id === cur.id)?.name ?? L("btn_khata"))
    : cur.name === "bill" && s ? (s.ledger.bills.find((b) => b.id === cur.id)?.number ?? L("bills_title"))
    : L(TITLES[cur.name]);
  let body: string;
  switch (cur.name) {
    case "home": body = s ? homeView(s) : setupView(null); break;
    case "talk": body = s ? talkView(s) : setupView(null); break;
    case "khata": body = s ? khataView(s) : setupView(null); break;
    case "customer": body = s ? customerView(s, cur.id) : setupView(null); break;
    case "bills": body = s ? billsView(s) : setupView(null); break;
    case "bill": body = s ? billView(s, cur.id) : setupView(null); break;
    case "today": body = s ? todayView(s) : setupView(null); break;
    case "ca": body = s ? caView(s) : setupView(null); break;
    case "setup": body = setupView(s); break;
  }
  const hasRail = s !== null;
  app.innerHTML = `<div class="shell${hasRail ? " with-rail" : ""}">
    ${hasRail ? sideNav(cur.name) : ""}
    <div class="main-col">
      ${header(title, back)}
      ${s ? browseStrip(cur.name) : ""}
      ${body}
      ${s && ui.activeDraft ? reminderDraftModalHtml(ui.activeDraft, dayKeyOf(nowCtx())) : ""}
      ${cur.name !== "home" ? siteFooter() : ""}
    </div>
    ${s && cur.name !== "home" && cur.name !== "talk" ? floatingDock(s) : ""}
  </div>`;
  const transcript = document.getElementById("transcript");
  if (transcript) transcript.scrollTop = transcript.scrollHeight;
  if (s && (cur.name === "home" || cur.name === "talk")) refreshSuggestions();
  if (s && (cur.name === "home" || cur.name === "today")) refreshAdvisor(false);
  if (s) syncHook?.record(s.ledger.entries);
  renderBar();
}

function resetToOnboarding(): void {
  stopSpeech();
  saved = { profile: null, session: null };
  ui.lines = [];
  ui.suggestions = [];
  ui.notices.clear();
  ui.confirm = null;
  ui.activeDraft = null;
  ui.payableFormOpen = false;
  ui.onbStep = 1;
  ui.setupRows = [];
  ui.setupDraft = draftFromSaved();
  ui.view = { name: "setup" };
  persist();
  render();
  speakReply(onboardingPromptText(1, currentLang()));
}

function goto(view: View): void {
  ui.notices.clear();
  ui.confirm = null;
  ui.newOpen = false;
  if (view.name === "setup") {
    ui.setupDraft = draftFromSaved();
    ui.setupRows = saved.session ? saved.session.items.map(itemToRow) : [];
  }
  ui.view = view;
  render();
  if (typeof window !== "undefined") window.scrollTo(0, 0);
  if (ui.continuous && ui.voiceOut && saved.session && view.name !== "home" && view.name !== "talk") {
    speakReply(readCurrentScreenAloud(saved.session, view));
  }
}

// ---------- event wiring ----------

document.addEventListener("click", (e) => {
  const el = (e.target as Element | null)?.closest<HTMLElement>("[data-act]");
  if (!el) return;
  const act = el.dataset.act;
  const id = el.dataset.id ?? "";
  switch (act) {
    case "go": goto({ name: el.dataset.to as View["name"] } as View); break;
    case "pulse": runText(el.dataset.say ?? ""); break; // K29 §1: the pulse only routes its phrase; nothing is written here
    case "back": goto(ui.view.name === "bill" ? { name: "bills" } : ui.view.name === "customer" ? { name: "khata" } : { name: "home" }); break;
    case "lang": {
      const l = el.dataset.lang as Lang;
      if (saved.session) { saved = { ...saved, session: { ...saved.session, lang: l } }; persist(); } else ui.lang = l;
      render();
      break;
    }
    case "type-toggle":
      if (ui.barOpen) { ui.barOpen = false; ui.typeOpen = false; renderBar(); } else focusBar();
      break;
    case "toggle-continuous": {
      ui.continuous = !ui.continuous;
      try { storage()?.setItem(CONTINUOUS_KEY, ui.continuous ? "1" : "0"); } catch { /* why: storage may be blocked; the setting holds for this visit */ }
      voice = { ...voice, continuous: ui.continuous };
      render();
      break;
    }
    case "bar-close": ui.barOpen = false; renderBar(); break;
    case "bar-toggle": ui.barOpen = !ui.barOpen; renderBar(); break;
    case "toggle-voice": {
      ui.voiceOut = !ui.voiceOut;
      try { storage()?.setItem(VOICE_KEY, ui.voiceOut ? "1" : "0"); } catch { /* why: storage may be blocked; the value stays in memory for this visit */ }
      if (!ui.voiceOut) stopSpeech();
      render();
      break;
    }
    case "toggle-theme": {
      const currentlyDark = ui.theme === "dark" || (ui.theme === null && typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches);
      ui.theme = currentlyDark ? "light" : "dark";
      applyTheme(ui.theme);
      try { storage()?.setItem(THEME_KEY, ui.theme); } catch { /* why: storage may be blocked; the value stays in memory for this visit */ }
      render();
      break;
    }
    case "briefing-speak": {
      if (saved.session) speakReply(briefingLines(saved.session).join(" "));
      break;
    }
    case "speak": {
      if (el.dataset.i !== undefined) {
        const idx = Number(el.dataset.i);
        const line = ui.lines[idx];
        if (line) speakReply(line.text);
      } else if (!saved.session) {
        speakReply(onboardingPromptText(ui.onbStep, currentLang()));
      } else {
        speakReply(readCurrentScreenAloud(saved.session));
      }
      break;
    }
    case "mic": void listen(); break;
    case "entry-yes": { const p = ui.entry; ui.entry = null; if (p) commitEntry(p); break; }
    case "entry-no": ui.entry = null; render(); break;
    case "yes": runText("haan"); break;
    case "no": runText("nahi"); break;
    case "quick": runText(el.dataset.text ?? ""); break;
    case "retry": {
      // K17 §4.2: drop the expired question and let the shopkeeper say it again.
      if (saved.session) { saved = { ...saved, session: { ...saved.session, pending: null } }; persist(); }
      render();
      focusBar();
      break;
    }
    case "notice-dismiss": {
      ui.notices.dismiss(Number(el.dataset.id));
      el.closest(".notice")?.remove();
      break;
    }
    case "khata-chip": ui.chip = (el.dataset.chip ?? "all") as KhataChip; render(); break;
    case "rename-open": ui.renameOpen = true; render(); break;
    case "phone-remove": removePhone(id); break;
    case "copy-bill": {
      // K17 §6.1: copy the plain bill text; a refused clipboard says so.
      const s = saved.session;
      const b = s?.ledger.bills.find((x) => x.id === id);
      if (!s || !b || !saved.profile) break;
      const copying = navigator.clipboard?.writeText(billText(s, saved.profile, b));
      if (!copying) { say(L("copy_failed"), "error"); render(); break; }
      copying.then(() => { say(L("copied")); render(); }, () => { say(L("copy_failed"), "error"); render(); });
      break;
    }
    case "customer": goto({ name: "customer", id }); break;
    case "bill": goto({ name: "bill", id }); break;
    case "prefill": ui.draft = el.dataset.text ?? ""; writeDraft(ui.draft); goto({ name: "talk" }); break;
    case "toggle-new": ui.newOpen = !ui.newOpen; render(); break;
    case "rev-ask": ui.confirm = `rev:${id}`; render(); break;
    case "rev-do": reverseMoneyEntry(id); break;
    case "rev-cancel": ui.confirm = null; render(); break;
    case "cancel-ask": ui.confirm = `cancel:${id}`; render(); break;
    case "backup": downloadBackup(); break;
    case "reset-shop": resetToOnboarding(); break;
    case "share": {
      const s = saved.session; const b = s?.ledger.bills.find((x) => x.id === id);
      if (s && saved.profile && b) void shareBill(billText(s, saved.profile, b));
      break;
    }
    case "bill-pdf": {
      const s = saved.session; const b = s?.ledger.bills.find((x) => x.id === id);
      if (s && b) void downloadBillPdf(s, b);
      break;
    }
    case "wa-remind": {
      const s = saved.session;
      const c = s?.customers.find((x) => x.id === id);
      if (!s || !c || !saved.profile) break;
      const due = balance(s.ledger, c.id);
      if (due <= 0) break;
      // K17 §1.2: the K15 reminder text, with the balance read from the ledger right now.
      const upiLink = saved.profile.upiId && isValidUpiId(saved.profile.upiId)
        ? upiPayLink({ upiId: saved.profile.upiId, payeeName: saved.profile.name, amountPaise: due, billNumber: `KHATA-${c.name}` })
        : null;
      const msg = buildMessage("reminder", { shopName: saved.profile.name, customerName: c.name, balancePaise: due, upiLink }, currentLang());
      void navigator.clipboard?.writeText(msg).catch(() => {});
      say(L("wa_copied"));
      render();
      window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank", "noopener");
      break;
    }
    case "wa-statement": {
      // K17 §1.3: the last 10 entries and the balance, from the ledger now.
      const s = saved.session;
      const c = s?.customers.find((x) => x.id === id);
      if (!s || !c || !saved.profile) break;
      const msg = buildMessage("statement", {
        shopName: saved.profile.name,
        customerName: c.name,
        balancePaise: balance(s.ledger, c.id),
        statementLines: statementLines(s.ledger.entries, c.id),
      }, currentLang());
      window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank", "noopener");
      break;
    }
    case "cust-statement-pdf": {
      if (saved.session) void downloadStatementPdf(saved.session, id);
      break;
    }
    case "toggle-pur-form": {
      ui.caPurFormOpen = !ui.caPurFormOpen;
      render();
      break;
    }
    case "set-pur-gstin": {
      const raw = typeof window !== "undefined" ? window.prompt("Enter Supplier 15-digit GSTIN (e.g. 27AABCU9603R1ZM):") : null;
      if (!raw) break;
      const gstin = raw.trim().toUpperCase();
      if (!isValidGstin(gstin)) {
        say("Invalid GSTIN format (expected 15 characters like 27AABCU9603R1ZM).", "error");
        render();
        break;
      }
      saved = {
        ...saved,
        purchases: (saved.purchases ?? []).map((p) =>
          p.id === id ? { ...p, supplierGstin: gstin, itcEligible: p.totalTaxPaise > 0 } : p
        ),
      };
      persist();
      say("Supplier GSTIN saved — ITC unlocked!");
      render();
      break;
    }
    case "ca-quick": {
      const q = el.dataset.q ?? "";
      if (q && saved.session && !ui.caChatBusy) void runCaChat(saved.session, q);
      break;
    }
    case "ca-speak-brief": {
      if (!saved.session) break;
      const snap = caSnapshotNow(saved.session);
      const top = analyzeAsCa(snap, saved.session.lang).slice(0, 3);
      const spoken = top.map((i) => `${i.title}. ${i.actionHint}`).join(" ");
      speakReply(spoken);
      break;
    }
    case "ca-speak-turn": {
      const txt = el.dataset.text ?? "";
      if (txt) speakReply(txt);
      break;
    }
    case "rec-sample": {
      if (!saved.session) break;
      const firstCust = saved.session.customers[0]?.name ?? "Ramesh Builders";
      const sampleCsv = [
        "Date,Narration,UTR,Debit,Credit",
        `${dayKeyOf(nowCtx())},UPI/432198765432/${firstCust}/pay@okaxis,432198765432,,5000.00`,
        `${dayKeyOf(nowCtx())},UPI/887766554433/UNKNOWN WALKIN,,1200.00`,
        `${dayKeyOf(nowCtx())},NEFT/LOCAL FREIGHT/99887766,2500.00,`,
      ].join("\n");
      runReconciliation(saved.session, parseBankCsv(sampleCsv, dayKeyOf(nowCtx())));
      break;
    }
    case "rec-speak": {
      if (saved.session && ui.reconciliation) {
        speakReply(speakableReconciliationBrief(ui.reconciliation, saved.session.lang));
      }
      break;
    }
    case "rec-confirm-one": {
      const idx = Number(el.dataset.idx);
      if (saved.session && Number.isInteger(idx)) postReconciledItems(saved.session, [idx]);
      break;
    }
    case "rec-confirm-all": {
      if (!saved.session || !ui.reconciliation) break;
      const indices = ui.reconciliation.items
        .map((it, i) => (!it.confirmed && it.matchedCustomerId && it.txn.direction === "credit" && it.status !== "duplicate" ? i : -1))
        .filter((i) => i >= 0);
      if (indices.length > 0) postReconciledItems(saved.session, indices);
      break;
    }
    case "inbox-sample": {
      if (!saved.session) break;
      const firstCust = saved.session.customers[0]?.name ?? "Ramesh Builders";
      const msgs: RawInboxMessage[] = [
        {
          id: newId(),
          channel: "email",
          sender: "Havells Billing",
          subject: "Tax Invoice HD-2026-99",
          body: "GSTIN: 27AABCU9603R1ZM Invoice No: HD-2026-99 Total Amount: Rs. 11,800.00 (18% GST)",
          receivedAt: nowCtx().now,
        },
        {
          id: newId(),
          channel: "whatsapp",
          sender: "Bank Alert",
          body: `Credited Rs. 5,000.00 via UPI from ${firstCust} Ref 432198765432 on ${dayKeyOf(nowCtx())}`,
          receivedAt: nowCtx().now,
        },
      ];
      ingestInboxMessages(saved.session, msgs);
      break;
    }
    case "inbox-speak": {
      if (saved.session) {
        speakReply(speakableInboxBrief(summarizeInboxBatch(ui.inboxItems), saved.session.lang));
      }
      break;
    }
    case "inbox-sync": {
      if (saved.session) void syncLiveInbox(saved.session);
      break;
    }
    case "inbox-post-all": {
      if (saved.session) postInboxMatched(saved.session);
      break;
    }
    case "followup-speak": {
      if (!saved.session) break;
      const snap = caSnapshotNow(saved.session);
      if (snap.followupPlan) speakReply(speakableFollowupPlan(snap.followupPlan, saved.session.lang));
      break;
    }
    case "followup-wa": {
      const msg = el.dataset.msg ?? "";
      if (msg) window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank", "noopener");
      break;
    }
    case "ca-export": {
      const s = saved.session;
      if (!s || !saved.profile) break;
      const pack = buildCaExportPack({
        shopName: saved.profile.name,
        gstin: saved.profile.gstin,
        regime: regimeOf(s.shop.taxStatus),
        ledger: s.ledger,
        purchases: saved.purchases ?? [],
        customers: s.customers,
        creditRules: saved.creditRules ?? {},
        nowIso: nowCtx().now,
      });
      const kind = el.dataset.kind;
      const day = dayKeyOf(nowCtx());
      const files: Record<string, { name: string; body: string; mime: string }> = {
        gstr1: { name: `lekhni-gstr1-sales-${day}.csv`, body: pack.gstr1SalesCsv, mime: "text/csv" },
        purchase: { name: `lekhni-purchase-itc-${day}.csv`, body: pack.purchaseItcCsv, mime: "text/csv" },
        aging: { name: `lekhni-party-aging-${day}.csv`, body: pack.partyAgingCsv, mime: "text/csv" },
        summary: { name: `lekhni-gst-summary-${day}.json`, body: pack.gstSummaryJson, mime: "application/json" },
      };
      const f = kind ? files[kind] : null;
      if (!f) break;
      const url = URL.createObjectURL(new Blob([f.body], { type: f.mime }));
      const a = document.createElement("a");
      a.href = url;
      a.download = f.name;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      say(`Downloaded ${f.name}`);
      render();
      break;
    }
    case "dup-open": ui.dup = null; goto({ name: "customer", id }); break;
    case "dup-new": addCustomer(ui.dup?.name ?? "", true); break;
    case "load-starter": {
      const form = el.closest("form");
      if (form) readSetupForm(form as HTMLFormElement);
      const existing = new Set(ui.setupRows.map((r) => r.name.toLowerCase()));
      // K27: a new shop takes the preset picked in onboarding; an existing shop keeps its saved type.
      const starter = starterItemsFor(saved.session ? saved.businessType ?? DEFAULT_BUSINESS_TYPE : ui.onbPreset);
      for (const it of starter) {
        if (!existing.has(it.name.toLowerCase())) ui.setupRows.push(itemToRow(it));
      }
      render();
      break;
    }
    case "import-tax": {
      if (ui.importPreview) ui.importPreview.confirmTax = !ui.importPreview.confirmTax;
      render();
      break;
    }
    case "import-cancel": {
      ui.importPreview = null;
      render();
      break;
    }
    case "import-go": {
      const form = el.closest("form");
      if (form) readSetupForm(form as HTMLFormElement);
      const p = ui.importPreview;
      if (!p) break;
      const items = itemsFromImport(p.rows, ui.setupDraft.taxStatus, p.confirmTax);
      const existing = new Set(ui.setupRows.map((r) => r.name.toLowerCase()));
      let added = 0;
      for (const it of items) {
        if (existing.has(it.name.toLowerCase())) continue;
        ui.setupRows.push(itemToRow(it));
        existing.add(it.name.toLowerCase());
        added++;
      }
      ui.importPreview = null;
      say(L("import_added").replace("{n}", String(added)));
      render();
      break;
    }
    case "item-add": {
      const form = el.closest("form");
      if (form) readSetupForm(form as HTMLFormElement);
      ui.setupRows.push({ name: "", unit: "kg", price: "", tax: "", hsn: "" });
      render();
      break;
    }
    case "item-remove": {
      const form = el.closest("form");
      if (form) readSetupForm(form as HTMLFormElement);
      ui.setupRows.splice(Number(el.dataset.i), 1);
      render();
      break;
    }
    case "onb-preset": {
      const p = el.dataset.preset as BusinessType | undefined;
      if (p === "trader" || p === "service") { ui.onbPreset = p; render(); }
      break;
    }
    case "onb-demo-shop": {
      ui.setupDraft.shopName = BUSINESS_PRESETS[ui.onbPreset].profile.name;
      ui.notices.clear();
      render();
      break;
    }
    case "onb-demo-full": {
      loadFullDemo(saved.session ? undefined : ui.onbPreset);
      break;
    }
    case "demo-script": {
      const sample = currentLang() === "hi"
        ? "पटेल कॉन्ट्रैक्टर्स को 5 पैकेट तार, 1200 रुपये, उधार"
        : currentLang() === "en"
          ? "Patel Contractors 5 packet wire 1200 rupees credit"
          : "Patel Contractors ko 5 packet wire, 1200 rupaye, udhaar";
      runText(sample);
      break;
    }
    case "demo-gst": {
      if (!saved.session || !saved.profile) loadFullDemo();
      const s = saved.session!;
      const p = saved.profile!;
      const gstRates: Record<string, { tax: number; hsn: string }> = {
        atta: { tax: 5, hsn: "1101" },
        chawal: { tax: 5, hsn: "1006" },
        sabun: { tax: 18, hsn: "3401" },
      };
      const items = s.items.map((it) => {
        const g = gstRates[it.name.toLowerCase()];
        return g ? { ...it, taxRatePercent: g.tax, hsn: g.hsn } : it;
      });
      saved = {
        session: { ...s, shop: { ...s.shop, taxStatus: "regular" }, items },
        profile: { ...p, gstin: p.gstin || "07AABCU9603R1ZM", stateCode: p.stateCode || "07" },
      };
      persist();
      ui.setupDraft = draftFromSaved();
      ui.setupRows = items.map(itemToRow);
      say("GST Demo Mode active (CGST+SGST on atta/chawal/sabun; doodh remains tax-not-set).");
      render();
      break;
    }
    case "onb-next": {
      const form = el.closest("form");
      if (form) readSetupForm(form as HTMLFormElement);
      if (ui.onbStep === 1 && ui.setupDraft.shopName.trim() === "") {
        say(L("need_shop"), "error");
        render();
        break;
      }
      ui.notices.clear();
      ui.onbStep = ui.onbStep === 1 ? 2 : 3;
      render();
      break;
    }
    case "onb-back": {
      const form = el.closest("form");
      if (form) readSetupForm(form as HTMLFormElement);
      ui.notices.clear();
      ui.onbStep = ui.onbStep === 3 ? 2 : 1;
      render();
      break;
    }
    case "onb-test-voice": {
      const sample = currentLang() === "hi"
        ? "नमस्ते! लेखनी तैयार है। बोलकर बिक्री और उधार लिखें।"
        : currentLang() === "en"
          ? "Hello! Lekhni is ready. Speak any sale or payment."
          : "Namaste! Lekhni tayaar hai. Bolkar bikri aur udhaar likhein.";
      speakReply(sample);
      break;
    }
    case "stop-voice": {
      stopSpeech();
      syncOrbDom();
      const stopBtn = document.getElementById("stop-voice-btn");
      if (stopBtn) stopBtn.hidden = true;
      break;
    }
    case "toggle-wispr": {
      ui.wisprAutoSend = !ui.wisprAutoSend;
      wispr.setEnabled(ui.wisprAutoSend);
      try { storage()?.setItem(WISPR_KEY, ui.wisprAutoSend ? "1" : "0"); } catch { /* why: storage may be blocked; the value stays in memory for this visit */ }
      render();
      break;
    }
    case "switch-preset": {
      const p = el.dataset.preset as BusinessType | undefined;
      if (p === "trader" || p === "service") loadFullDemo(p);
      break;
    }
    case "speak-briefing": {
      const s = saved.session;
      if (!s) break;
      const snap = computeIntel(saved, nowCtx().now);
      if (!snap) break;
      const text = renderBriefing(snap.briefing, s.customers, s.lang).join(" ");
      speakReply(text);
      say(text);
      break;
    }
    case "toggle-payable-form": {
      ui.payableFormOpen = !ui.payableFormOpen;
      render();
      break;
    }
    case "mark-commitment-paid": {
      if (!saved.commitments) break;
      saved = { ...saved, commitments: setCommitmentStatus(localActor(), saved.commitments, id, "paid", nowCtx().now) };
      persist();
      say("Payable marked paid.");
      render();
      break;
    }
    case "advisor-refresh": {
      refreshAdvisor(true);
      render();
      break;
    }
    case "advisor-dismiss": {
      const sug = ui.advisor?.shown.find((x) => x.id === id);
      const snap = computeIntel(saved, nowCtx().now);
      if (!sug || !snap) break;
      saved = { ...saved, advisorMemory: recordOutcome(ensureAdvisorMemory(saved.advisorMemory), sug, "dismissed", snap.pack) };
      persist();
      refreshAdvisor(true);
      render();
      break;
    }
    case "advisor-act": {
      const sug = ui.advisor?.shown.find((x) => x.id === id);
      const snap = computeIntel(saved, nowCtx().now);
      if (!sug || !snap) break;
      saved = { ...saved, advisorMemory: recordOutcome(ensureAdvisorMemory(saved.advisorMemory), sug, "accepted", snap.pack) };
      persist();
      const { opens, params } = sug.action;
      if (opens === "k21_draft" && params.customerId) {
        ui.activeDraft = prepareReminderDraft(saved, params.customerId, nowCtx().now);
        render();
      } else if (opens === "k20_question") {
        runText(currentLang() === "en" ? "Who owes the most?" : "Sabse zyada baaki kiska hai?");
      } else if (opens === "k22_commitment") {
        ui.payableFormOpen = true;
        render();
      } else if (opens === "customer_view" && params.customerId) {
        goto({ name: "customer", id: params.customerId });
      } else if (opens === "item_view") {
        goto({ name: "setup" });
      }
      break;
    }
    case "draft-reminder": {
      // K22 §5: opens the K21 draft only. Nothing is sent from here; the owner approves it in the draft.
      ui.activeDraft = prepareReminderDraft(saved, id, nowCtx().now);
      render();
      break;
    }
    case "draft-close": {
      ui.activeDraft = null;
      render();
      break;
    }
    case "draft-copy": {
      if (!ui.activeDraft) break;
      void navigator.clipboard?.writeText(ui.activeDraft.text);
      say("Reminder copied.");
      break;
    }
    case "draft-shared": {
      const remId = el.dataset.rem ?? "";
      if (remId) {
        const now = nowCtx().now;
        let remState = saved.reminders ?? { events: [] };
        remState = recordReminderEvent(remState, { type: "queue", reminderId: remId, customerId: id, level: 1 }, now);
        remState = recordReminderEvent(remState, { type: "approve", reminderId: remId }, now);
        remState = recordReminderEvent(remState, { type: "share", reminderId: remId }, now);
        saved = { ...saved, reminders: remState };
        persist();
      }
      break;
    }
    case "collections-prepare": {
      // K21 §1 A2: the owner's first tap. Queues and approves one reminder; nothing is sent here.
      const nextReminders = prepareCollectionItem(localActor(), saved, id, nowCtx().now);
      if (nextReminders) { saved = { ...saved, reminders: nextReminders }; persist(); }
      render();
      break;
    }
    case "collections-share": {
      // K21 §1 A2: the owner's second tap. The share sheet opens inside this click, the text leaves by the phone's share.
      const nav = navigator;
      void shareCollectionReminder(localActor(), saved, el.dataset.rem ?? "", nowCtx().now, {
        share: typeof nav.share === "function" ? (d) => nav.share(d) : undefined,
        copy: (t) => nav.clipboard.writeText(t),
      }).then((out) => {
        if (!out) return;
        saved = { ...saved, reminders: out.state };
        persist();
        const notice = shareNotice(out.result);
        if (notice) say(notice.text, notice.type);
        render();
      });
      break;
    }
    default: break;
  }
});

document.addEventListener("toggle", (e) => {
  const el = e.target as HTMLDetailsElement;
  if (el.classList?.contains("transcript-box")) ui.transcriptOpen = el.open;
}, true);

document.addEventListener("change", (e) => {
  const t = e.target as HTMLInputElement | HTMLSelectElement;
  if (t.id === "tax-status-select") {
    const form = t.closest("form");
    if (form) readSetupForm(form as HTMLFormElement);
    ui.setupOptionalOpen = true;
    render();
    return;
  }
  if (t.id === "inv-upload" && (t as HTMLInputElement).files?.[0]) {
    const form = t.closest("form");
    if (form) readSetupForm(form as HTMLFormElement);
    const file = (t as HTMLInputElement).files![0];
    void file.text().then((raw) => {
      ui.importPreview = { ...parseImportFile(raw, ui.setupDraft.taxStatus), fileName: file.name, confirmTax: false };
      ui.notices.clear();
      render();
    });
  }
});

document.addEventListener("keydown", (e) => {
  const t = e.target as HTMLElement;
  if (t.id === "onb-shop" && e.key === "Enter") {
    e.preventDefault();
    ui.setupDraft.shopName = (t as HTMLInputElement).value;
    if (ui.setupDraft.shopName.trim() === "") { say(L("need_shop"), "error"); render(); return; }
    ui.notices.clear();
    ui.onbStep = 2;
    render();
    return;
  }
  if (t.id === "typebox" && e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    runText((t as HTMLTextAreaElement).value);
    return;
  }
  if (t.id === "typebox" && e.key === "Escape" && ui.barOpen) {
    ui.barOpen = false;
    renderBar();
    return;
  }
  // Backup to the bar's own typing: Ctrl/Cmd+K, or "/" outside a field, focuses the bar from any page.
  const editable = t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName);
  if (isBarShortcut(e.key, e.metaKey || e.ctrlKey, editable)) {
    e.preventDefault();
    focusBar();
    return;
  }
  // Wispr Flow idle keystroke capture on any page, without stealing focus from forms.
  if (shouldCaptureIdleKey(e.target, e.key, e.metaKey || e.ctrlKey)) {
    // Wispr Flow and typing land in the agent box. The first character is kept, not lost while the sheet opens.
    const printable = e.key.length === 1 && !e.metaKey && !e.ctrlKey;
    focusBar();
    const box = document.getElementById("typebox") as HTMLTextAreaElement | null;
    if (printable && box) { e.preventDefault(); box.value += e.key; ui.draft = box.value; writeDraft(ui.draft); }
  }
});

// Wispr Flow idle paste capture on any page (e.g. Cmd+V injection when focus is outside a form field).
document.addEventListener("paste", (e) => {
  if (!saved.session) return;
  const t = e.target as HTMLElement | null;
  if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
  const text = e.clipboardData?.getData("text")?.trim();
  if (!text) return;
  e.preventDefault();
  ui.barOpen = true;
  renderBar();
  const box = document.getElementById("typebox") as HTMLTextAreaElement | null;
  if (!box) return;
  box.focus();
  box.value = text;
  ui.draft = text;
  writeDraft(text);
  syncBarSend();
  wispr.handleInput({ value: text, inputType: "insertFromPaste", data: text });
});

async function syncLiveInbox(s: Session): Promise<void> {
  try {
    const res = await fetch(`${INBOX_WORKER_URL}/api/inbox`);
    const data = (await res.json()) as { ok?: boolean; items?: RawInboxMessage[] };
    if (!data.ok || !Array.isArray(data.items)) {
      say("Could not read live inbox.", "error");
      render();
      return;
    }
    const existingIds = new Set(ui.inboxItems.map((i) => i.id.split("-csv-")[0].split("-sms-")[0]));
    const fresh = data.items.filter((m) => !existingIds.has(m.id));
    if (fresh.length === 0) {
      say("Live inbox is up to date (0 new messages).");
      render();
      return;
    }
    ingestInboxMessages(s, fresh);
  } catch (err) {
    say(err instanceof Error ? err.message : "Live inbox sync failed", "error");
    render();
  }
}

function ingestInboxMessages(s: Session, msgs: RawInboxMessage[]): void {
  const ctx = {
    shopId: s.shop.id,
    shopStateCode: saved.profile?.stateCode ?? null,
    ledger: s.ledger,
    customers: s.customers,
    openCommitments: commitmentsOf(saved.commitments ?? { events: [] }).filter((c) => c.status === "open"),
    existingUtrs: new Set(saved.reconciledUtrs ?? []),
  };
  const added = msgs.flatMap((m) => processInboxMessage(m, ctx));
  ui.inboxItems = [...added, ...ui.inboxItems];
  say(`Processed ${added.filter((i) => i.status !== "ignored").length} inbox item(s).`);
  render();
}

function postInboxMatched(s: Session): void {
  let ledger = s.ledger;
  const purchases = [...(saved.purchases ?? [])];
  const utrs = new Set(saved.reconciledUtrs ?? []);
  let posted = 0;

  ui.inboxItems = ui.inboxItems.map((it) => {
    if (it.status !== "auto_matched") return it;
    if (it.draftPurchase) {
      purchases.push(it.draftPurchase);
      posted++;
      return { ...it, status: "posted" as const };
    }
    if (it.reconciled?.matchedCustomerId && it.reconciled.txn.direction === "credit") {
      const t = it.reconciled.txn;
      ledger = appendEntry(ledger, {
        id: newId(),
        shopId: s.shop.id,
        customerId: it.reconciled.matchedCustomerId,
        kind: "payment",
        amountPaise: -t.amountPaise,
        billId: null,
        createdAt: `${t.date}T12:00:00+05:30`,
        confirmedByUser: true,
        source: "import",
        note: t.utr ? `Inbox UTR:${t.utr}` : t.narration.slice(0, 60),
        reversesEntryId: null,
      });
      if (t.utr) utrs.add(t.utr);
      posted++;
      return { ...it, status: "posted" as const };
    }
    return it;
  });

  if (posted > 0) {
    saved = { ...saved, session: { ...s, ledger }, purchases, reconciledUtrs: [...utrs] };
    persist();
    say(`Posted ${posted} auto-matched inbox item(s).`);
    render();
  }
}

function runReconciliation(s: Session, txns: ParsedBankTxn[]): void {
  const existingUtrs = new Set(saved.reconciledUtrs ?? []);
  ui.reconciliation = reconcileTransactions({
    txns,
    ledger: s.ledger,
    customers: s.customers,
    openCommitments: commitmentsOf(saved.commitments ?? { events: [] }).filter((c) => c.status === "open"),
    existingUtrs,
  });
  say(`Reconciled ${txns.length} bank/UPI entries.`);
  render();
}

function postReconciledItems(s: Session, indices: number[]): void {
  if (!ui.reconciliation) return;
  let ledger = s.ledger;
  const utrs = new Set(saved.reconciledUtrs ?? []);
  const items = ui.reconciliation.items.slice();
  let posted = 0;

  for (const idx of indices) {
    const it = items[idx];
    if (!it || it.confirmed || !it.matchedCustomerId || it.txn.direction !== "credit") continue;
    ledger = appendEntry(ledger, {
      id: newId(),
      shopId: s.shop.id,
      customerId: it.matchedCustomerId,
      kind: "payment",
      amountPaise: -it.txn.amountPaise,
      billId: null,
      createdAt: `${it.txn.date}T12:00:00+05:30`,
      confirmedByUser: true,
      source: "import",
      note: it.txn.utr ? `UPI/Bank UTR:${it.txn.utr}` : it.txn.narration.slice(0, 60),
      reversesEntryId: null,
    });
    if (it.txn.utr) utrs.add(it.txn.utr);
    items[idx] = { ...it, confirmed: true };
    posted++;
  }

  if (posted > 0) {
    saved = { ...saved, session: { ...s, ledger }, reconciledUtrs: [...utrs] };
    ui.reconciliation = { ...ui.reconciliation, items };
    persist();
    say(`Posted ${posted} reconciled payment(s) to khata.`);
    render();
  }
}

async function runCaChat(s: Session, question: string): Promise<void> {
  const q = question.trim();
  if (!q) return;
  ui.caChat = [...ui.caChat, { role: "user", text: q }];
  ui.caChatBusy = true;
  render();
  const snap = caSnapshotNow(s);
  const client = ui.aiConfig.provider === "ollama" ? ollamaClient() : null;
  const reply = await chatWithCaAgent(q, snap, ui.caChat, { client });
  ui.caChat = [
    ...ui.caChat,
    { role: "assistant", text: reply.answer, reasoning: reply.reasoning, mode: reply.mode },
  ];
  ui.caChatBusy = false;
  render();
  if (ui.voiceOut) speakReply(reply.answer);
  const log = document.getElementById("ca-chat-log");
  if (log) log.scrollTop = log.scrollHeight;
}

document.addEventListener("submit", (e) => {
  const form = e.target as HTMLFormElement;
  const act = form.dataset.act;
  if (act === "ca-chat-form") {
    e.preventDefault();
    const input = form.querySelector<HTMLInputElement>("#ca-chat-input");
    if (input && saved.session && !ui.caChatBusy) {
      const q = input.value;
      input.value = "";
      void runCaChat(saved.session, q);
    }
    return;
  }
  if (act === "add-purchase-form") {
    e.preventDefault();
    const s = saved.session;
    if (!s) return;
    const supplierName = (form.querySelector<HTMLInputElement>("#pur-supplier")?.value ?? "").trim();
    const supplierGstin = (form.querySelector<HTMLInputElement>("#pur-gstin")?.value ?? "").trim() || null;
    const invoiceNumber = (form.querySelector<HTMLInputElement>("#pur-inv")?.value ?? "").trim();
    const invoiceDate = (form.querySelector<HTMLInputElement>("#pur-date")?.value ?? "").trim();
    const category = (form.querySelector<HTMLSelectElement>("#pur-cat")?.value ?? "stock") as PurchaseCategory;
    const itemName = (form.querySelector<HTMLInputElement>("#pur-item")?.value ?? "").trim();
    const qty = Math.max(1, Math.floor(Number(form.querySelector<HTMLInputElement>("#pur-qty")?.value ?? "1") || 1));
    const taxablePaise = parseRupeesToPaise(form.querySelector<HTMLInputElement>("#pur-taxable")?.value ?? "");
    const taxRatePercent = Number(form.querySelector<HTMLSelectElement>("#pur-rate")?.value ?? "18");
    if (!supplierName || !invoiceNumber || !invoiceDate || !itemName || taxablePaise === null) {
      say("Please fill all required purchase bill fields.", "error");
      render();
      return;
    }
    const bill = buildPurchaseBill({
      id: newId(),
      shopId: s.shop.id,
      supplierName,
      supplierGstin,
      invoiceNumber,
      invoiceDate,
      category,
      shopStateCode: saved.profile?.stateCode ?? null,
      lines: [{ itemName, qty, taxablePaise, taxRatePercent }],
      createdAt: nowCtx().now,
    });
    saved = { ...saved, purchases: [...(saved.purchases ?? []), bill] };
    ui.caPurFormOpen = false;
    persist();
    say(bill.itcEligible ? "Purchase bill saved (ITC eligible)." : "Purchase bill saved (ITC blocked: add valid GSTIN).");
    render();
    return;
  }
  if (act === "rec-paste-form") {
    e.preventDefault();
    const s = saved.session;
    if (!s) return;
    const raw = form.querySelector<HTMLTextAreaElement>("#rec-sms-text")?.value ?? "";
    const txns = raw.includes(",") && /date|narration|credit|debit/i.test(raw.split(/\r?\n/)[0] ?? "")
      ? parseBankCsv(raw, dayKeyOf(nowCtx()))
      : parseUpiText(raw, dayKeyOf(nowCtx()));
    if (txns.length === 0) {
      say("No valid bank CSV or UPI/SMS transactions found.", "error");
      render();
      return;
    }
    runReconciliation(s, txns);
    return;
  }
  if (act === "inbox-paste-form") {
    e.preventDefault();
    const s = saved.session;
    if (!s) return;
    const channel = (form.querySelector<HTMLSelectElement>("#inb-channel")?.value ?? "email") as InboxChannel;
    const sender = (form.querySelector<HTMLInputElement>("#inb-sender")?.value ?? "").trim() || "Sender";
    const subject = (form.querySelector<HTMLInputElement>("#inb-subject")?.value ?? "").trim();
    const body = (form.querySelector<HTMLTextAreaElement>("#inb-body")?.value ?? "").trim();
    if (!body) { say("Paste an email or WhatsApp message first.", "error"); render(); return; }
    ingestInboxMessages(s, [{ id: newId(), channel, sender, subject, body, receivedAt: nowCtx().now }]);
    return;
  }
  const kind = form.dataset.form;
  if (!kind) return;
  e.preventDefault();
  if (kind === "type") runText(String(new FormData(form).get("text") ?? ""));
  else if (kind === "newcust") addCustomer(String(new FormData(form).get("name") ?? ""));
  else if (kind === "setup") saveSetup(form);
  else if (kind === "rename") renameCustomer(form.dataset.id ?? "", String(new FormData(form).get("name") ?? ""));
  else if (kind === "phone") savePhoneFor(form.dataset.id ?? "", String(new FormData(form).get("phone") ?? ""), new FormData(form).get("consent") === "on");
  else if (kind === "cancel") cancelSavedBill(form.dataset.id ?? "", String(new FormData(form).get("reason") ?? ""));
  else if (kind === "add-commitment") {
    const fd = new FormData(form);
    const label = String(fd.get("label") ?? "").trim();
    const paise = parseRupeesToPaise(String(fd.get("amount") ?? ""));
    const dueDate = String(fd.get("dueDate") ?? "").trim();
    if (!label || !paise || !dueDate) { say("Enter valid payable label, amount, and due date.", "error"); render(); return; }
    saved = {
      ...saved,
      commitments: addCommitment(localActor(), saved.commitments ?? { events: [] }, { label, amountPaise: paise, dueDate }, newId(), nowCtx().now, true),
    };
    ui.payableFormOpen = false;
    persist();
    say("Payable added to Cash-Shortage Radar.");
    render();
  } else if (kind === "update-cash") {
    const paise = parseRupeesToPaise(String(new FormData(form).get("cash") ?? ""));
    if (paise === null) { say("Enter a valid cash amount.", "error"); return; }
    saved = { ...saved, cashOnHand: { paise, asOf: dayKeyOf(nowCtx()) } };
    persist();
    say("Cash on hand updated.");
    render();
  } else if (kind === "record-promise") {
    const promisedOn = String(new FormData(form).get("promisedOn") ?? "").trim();
    const remId = form.dataset.rem ?? "";
    const custId = form.dataset.id ?? "";
    if (!promisedOn || !remId) return;
    recordPromise(remId, custId, promisedOn);
    say(`Promise recorded for ${promisedOn} — Cash Radar updated.`);
    render();
  } else if (kind === "credit-limit") {
    const custId = form.dataset.id ?? "";
    if (!custId) return;
    const fd = new FormData(form);
    const limitRaw = String(fd.get("limitRupees") ?? "").trim();
    const daysRaw = String(fd.get("maxDays") ?? "").trim();
    const creditLimitPaise = limitRaw ? parseRupeesToPaise(limitRaw) : null;
    const maxOverdueDays = daysRaw ? Math.max(0, Math.floor(Number(daysRaw))) : null;
    saved = {
      ...saved,
      creditRules: {
        ...(saved.creditRules ?? {}),
        [custId]: {
          creditLimitPaise,
          maxOverdueDays: Number.isFinite(maxOverdueDays as number) ? maxOverdueDays : null,
        },
      },
    };
    persist();
    say("Credit limit guardrail saved.");
    render();
  }
});

// K14 §3: a reply stops at once when the shopkeeper starts typing or dictating into the composer. Our own writes do not stop it.
const stopOnDictation = dictationStopHandler(() => {
  if (ui.speaking || ui.ttsState === "loading") ttsEngine.stop();
});
for (const type of DICTATION_EVENTS) document.addEventListener(type, stopOnDictation);

document.addEventListener("input", (e) => {
  const t = e.target as HTMLElement;
  if (t.id === "typebox") {
    const val = (t as HTMLTextAreaElement).value;
    ui.draft = val;
    writeDraft(val);
    syncBarSend();
    wispr.handleInput({ value: val, inputType: (e as InputEvent).inputType ?? "", data: (e as InputEvent).data ?? null });
  } else if (t.id === "search") {
    ui.query = (t as HTMLInputElement).value;
    const body = document.getElementById("khata-body");
    if (body && saved.session) body.innerHTML = khataBodyHtml(saved.session);
  }
});

document.addEventListener("change", (e) => {
  const t = e.target as HTMLInputElement;
  if (t.id === "rec-csv-file" && t.files?.[0] && saved.session) {
    const s = saved.session;
    void t.files[0].text().then((txt) => {
      const txns = parseBankCsv(txt, dayKeyOf(nowCtx()));
      if (txns.length === 0) {
        say("No valid rows found in CSV.", "error");
        render();
        return;
      }
      runReconciliation(s, txns);
    });
  }
});

// K19 §6: the first open of an IST day at or after 05:00 lands on Aaj ka hisaab, where the briefing is. Records the date once.
const openedMs = Date.now();
if (saved.session && briefingDue(saved.session.shop, openedMs)) {
  saved = { ...saved, session: { ...saved.session, shop: markBriefingShown(saved.session.shop, openedMs) } };
  persist();
  ui.view = { name: "today" };
}
render();
void bootSync();
// On a desktop, dictation (Wispr Flow) types into whatever field has focus, so the bar takes focus on open.
// Not on phones: a focused field there would open the keyboard.
