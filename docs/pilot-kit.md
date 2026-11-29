# Pilot kit (K12 §1, §3, §4, §7)

What the agent built, and how the founder uses it. Nothing here holds real shop data. The local log is written to `pilot/local/` and is git-ignored.

## Rules that apply to every file in the kit
- Shops are opaque codes (`S01` to `S10`). Never a shop name, owner name, customer name or phone number.
- The checker rejects any field outside the schema, and it flags phone numbers and email addresses in free text.
- It cannot detect a customer's name in free text. Use a sample name in any phrase or note (K13 §6).
- Money is integer paise. Rupee input is converted without floats (`1234.50` becomes `123450`).
- Logs are append-only. A mistake is corrected with a new record, not an edit.

## 1. Logging (`node scripts/pilot.mjs log ...`)
| Command | Use |
|---|---|
| `log support --shop S01 --week 2 --area voice --question "..."` | A support request. Every one is a product gap (K12 §1). Areas: setup, sale_entry, voice, reversal, khata_balance, bill, sync, login, other. |
| `log sale-test --shop S01 --week 1 --mode voice --seconds 12.5 --parser-correct yes --readback-changed no [--phrase "..."]` | One observed sale: time to record, whether the parser got it right, whether the shop changed the read-back. |
| `log price --shop S01 --week 3 --choice pay99 --paid yes --reason fair` | One shop's price choice (K12 §4). Choices: `pay99`, `pay199`, `free50`. Reasons: fair, too_expensive, need_more_entries, not_daily, other. |
| `log mismatch --shop S01 --week 2 --paper 1234.50 --app 1200` | One paper-book comparison. Gives the record an id (`mm-001`). |
| `log resolve --shop S01 --week 3 --id mm-001 --cause timing_cutoff --note "..."` | Explains a mismatch. Causes: entry_missing_in_app, entry_missing_in_paper, wrong_amount, wrong_customer, reversal_not_in_paper, timing_cutoff, paper_error, unknown. `unknown` never counts as explained. |
| `check` | Validates the whole log. Run it after each visit. |

The log is `pilot/local/pilot-log.jsonl`. Pass `--log FILE` to use another one.

## 2. Ledger export format (input to `measures` and `review`)
The app's own backup export (K09 §4) is not built in this format yet. A script must produce this file from a shop's backup. The script maps each shop to its code and drops names, phone numbers and notes. The checker rejects any file that still has them.

```json
{
  "format": "lekhni-pilot-export",
  "version": 1,
  "pilotStart": "2026-12-07",
  "shops": [
    {
      "shopCode": "S01",
      "entries": [
        { "id": "01J...", "customerId": null, "kind": "cash_sale", "amountPaise": 4000,
          "createdAt": "2026-12-07T10:00:00.000Z", "source": "voice",
          "reversesEntryId": null, "confirmedByUser": true }
      ]
    }
  ]
}
```
- `kind`: credit_sale, cash_sale, payment, reversal, opening_balance (K03 §1).
- Days are counted in India time (IST). Day 0 is `pilotStart`. Week n is days 7(n-1) to 7n-1.
- Opening balances and reversals do not count as entries for daily use.

## 3. Measures and exit review
```bash
node scripts/pilot.mjs measures --export FILE --week 4
node scripts/pilot.mjs review --export FILE --week 4
node scripts/pilot.mjs price-check FILE.json
```
- `measures` prints each K12 §3 measure with its target and status. Only week 4 gives PASS or FAIL. Other weeks show TRACK. A measure with no data shows NO DATA, not a pass.
- `review` applies the K12 §7 Go rule. Keep and Stop are described in `docs/pilot-review.md`.

## 4. Price-test record (K12 §4): template
One record per shop, in week 3 (or week 4 for a shop that was not ready). The checker enforces the rules below.

| Field | Values | Rule |
|---|---|---|
| shopCode | S01 to S10 | One price record per shop |
| week | 3 or 4 | Price test only in weeks 3 and 4 |
| choice | pay99, pay199, free50 | Pay ₹99 or ₹199, or stay free (50 entries a month) |
| paid | yes or no | A free-plan shop cannot be paid. "Willing" means choice is pay99 or pay199; "paying" means paid is yes. |
| reason | fair, too_expensive, need_more_entries, not_daily, other | One coded reason |
| note | optional, no names or numbers | |

Log it with `log price`, or check a standalone file with `price-check`.

## 5. Paper-book mismatch record (K12 §1): template and rule
One `log mismatch` record per comparison, with the paper total and the app total in rupees, at the shop's visit. Any difference is logged as a bug with the amount too (K12 §1): add a `support` record with area `khata_balance`.

**Rule:** the unexplained rupees must be zero by week 4. A difference is explained when its latest `resolve` record has a known cause. Rupees explained are counted as zero. The check adds up the absolute difference of each open mismatch in weeks 1 to 4. `measures` shows it as the row "Unexplained paper-book mismatch (rupees)", and it passes only at zero.

## 6. Tests
- `src/pilot/pilot.test.ts`: measures, validation, the mismatch rule, the price checker, the exit rules and the personal-data guard, on a fake export.
- `src/pilot/pilot-cli.test.ts`: the CLI end to end in a temp folder. It never touches `pilot/local/`.
