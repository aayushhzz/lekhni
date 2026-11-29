// AI assistant contracts for Lekhni: screen-aware context, provider configuration, suggestions, and answers.
import type { Lang } from "../engine/types";

export interface ScreenContext {
  view: string;
  lang: Lang;
  shopName: string;
  todayNetPaise: number;
  todayCashPaise: number;
  todayCreditPaise: number;
  todayPaymentsPaise: number;
  topOwed: { name: string; balancePaise: number }[];
  items: string[];
  activeCustomer: { name: string; balancePaise: number; recentCount: number } | null;
  activeBill: { number: string; totalPaise: number; status: string } | null;
  pendingPrompt: string | null;
  recentTurns: { who: "you" | "app"; text: string }[];
}

export interface AiConfig {
  provider: "local-smart" | "gemini" | "ollama";
  apiKey?: string;
  model?: string;
  baseUrl?: string;
  thinkingBudget?: number;
}

export interface AiSuggestion {
  label: string;
  utterance: string;
  kind: "sale" | "payment" | "query" | "advice";
}

export interface AiAnswer {
  text: string;
  source: "llm" | "local";
  suggestions: AiSuggestion[];
}
