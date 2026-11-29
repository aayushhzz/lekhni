// Pure ScreenContext builder from Session, Profile, active view, chat lines, and dayKey.
// No clock reads, no network, no ledger mutation.
import type { Session } from "../engine/types";
import { balance } from "../ledger/ledger";
import { daySummary, owedRows, type Profile } from "../ui/state";
import type { ScreenContext } from "./types";

export interface ScreenViewRef {
  name: string;
  id?: string;
}

export interface ChatLineRef {
  who: "you" | "app";
  text: string;
}

const MAX_TOP_OWED = 10;
const MAX_RECENT_TURNS = 6;

/** Builds a compact, pure ScreenContext snapshot for suggestions and Q&A. */
export function buildScreenContext(
  session: Session | null,
  profile: Profile | null,
  view: ScreenViewRef,
  lines: readonly ChatLineRef[] = [],
  dayKey = "",
): ScreenContext {
  const recentTurns = lines.slice(-MAX_RECENT_TURNS).map((l) => ({ who: l.who, text: l.text }));
  const profileName = profile?.name.trim() ?? "";

  if (!session) {
    return {
      view: view.name,
      lang: "hinglish",
      shopName: profileName || "Lekhni",
      todayNetPaise: 0,
      todayCashPaise: 0,
      todayCreditPaise: 0,
      todayPaymentsPaise: 0,
      topOwed: [],
      items: [],
      activeCustomer: null,
      activeBill: null,
      pendingPrompt: null,
      recentTurns,
    };
  }

  const summary = daySummary(session.ledger, dayKey);
  const topOwed = owedRows(session, MAX_TOP_OWED).map((r) => ({
    name: r.customer.name,
    balancePaise: r.balance,
  }));

  let activeCustomer: ScreenContext["activeCustomer"] = null;
  if (view.name === "customer" && view.id) {
    const customer = session.customers.find((c) => c.id === view.id);
    if (customer) {
      const recentCount = session.ledger.entries.filter((e) => e.customerId === customer.id).length;
      activeCustomer = {
        name: customer.name,
        balancePaise: balance(session.ledger, customer.id),
        recentCount,
      };
    }
  }

  let activeBill: ScreenContext["activeBill"] = null;
  if (view.name === "bill" && view.id) {
    const bill = session.ledger.bills.find((b) => b.id === view.id);
    if (bill) {
      activeBill = {
        number: bill.number,
        totalPaise: bill.totalPaise,
        status: bill.status,
      };
    }
  }

  return {
    view: view.name,
    lang: session.lang,
    shopName: profileName || session.shop.id || "Lekhni",
    todayNetPaise: summary.net,
    todayCashPaise: summary.cashSalesPaise,
    todayCreditPaise: summary.creditSalesPaise,
    todayPaymentsPaise: summary.paymentsPaise,
    topOwed,
    items: session.items.map((it) => it.name),
    activeCustomer,
    activeBill,
    pendingPrompt: session.pending?.prompt ?? null,
    recentTurns,
  };
}
