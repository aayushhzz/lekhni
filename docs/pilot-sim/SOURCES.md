# Sources for the SIMULATED pilot

SIMULATED, not a real pilot. Every fact below is a public figure, recorded with its URL and the date it was read. Only facts and numbers are taken. No text is copied. Read date for all rows: 2026-12-13.

| ID | Source | URL | Page date shown | Used for | Status |
|---|---|---|---|---|---|
| S1 | Department of Consumer Affairs, Price Monitoring System, All-India average retail prices | https://fcainfoweb.nic.in/Default.aspx | "As on 12/12/2026" | Seed item prices (retail, ₹/kg): atta 38.56, rice 47.29, gram dal 96.54, tur dal 136.96 (first run). Extended on 13 Dec 2026 (fetched again, same page and date) with moong dal 115.62, masoor 90.20, urad 126.93, sugar 61.41, salt 22.64 (listed as "Salt Pack (Iodised)"), besan 101.20, and ₹/litre for mustard oil 224.89 (listed as "Mustard Oil (Packed)") and groundnut oil 212.22 (listed as "Groundnut Oil (Packed)"). Stored as paise in `seed.json` (`pricePaiseSource`). | Fetched and used. The page also lists wholesale prices per quintal. Those were not used. Oil prices are per litre, so the sim's oil phrases say "litre". |
| S2 | CBIC, GST goods and services rates | https://cbic-gst.gov.in/gst-goods-services-rates.html | Page says "Last Updated: 10 December 2026" | Intended for HSN and GST slabs. | **Failed for rates.** The page is a landing page with no rate table. It links to taxinformation.cbic.gov.in, which was not followed (outside the domain of this page). No rate was taken from it. Item tax rates are therefore left null ("tax not set", L5). |
| S3 | Shivam Jain, summary of Sungu, Alhorr and Srivastava, "Between Trust and Trade" (London Business School Wheeler blog) | https://wheelerblog.london.edu/between-trust-and-trade-on-informal-credit-networks-in-india-2/ | Posted 13 April 2026 | Context only. The page reports about 12% of customers at an average store get store credit in a month, those customers give over 30% of store revenue, and about half of roughly 200 owners keep any written records. | Fetched. Not used as a simulation parameter. |
| S4 | OkCredit Annual Report 2021 (vendor report, a self-reported figure) | https://okcredit.in/assets/OkCredit_Annual_Report_2021.pdf | 2021 | Basis for the 35% credit share in the sales mix (the report gives a 25% to 40% range of brick-and-mortar transactions on credit). | **Read from a search summary only, not the PDF.** Treat as weak. |

## Left out or not used
- CBIC rate schedules from search results (S2 and search snippets for HSN 1006, 1101, 0901, 0902, 1701). Not verified against an official page, so not used. The simulation sets no tax rates.
- Wholesale price figures on S1 (per quintal). Not a retail price.
- Any khata-software vendor claims beyond S4.

## Sim-authored assumptions (not from a source)
These are set by the simulation author and are not facts. They are listed in `docs/pilot-sim/seed.json` under `payBehaviour`, and in `REPORT.md`.
- Sales mix: 35% on credit. Quantities 1, 2, 3 or 5 kg. Customers chosen uniformly from 12 invented customers.
- Payment rates: normal payers pay on about 1 day in 10 when they owe. Three slow payers pay on about 1 day in 200. This is so some balances pass the 30-day overdue line.
- Shop cash on hand held at ₹3,500.00 each day. Two commitments (`bijli bill`, `distributor udhaar`) entered as the owner would.
- 5% of sales phrases are left without an amount (see REPORT).
