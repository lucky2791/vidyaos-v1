# Accounting in VidyaOS

## School side

| Screen | What it shows |
|---|---|
| Accounts → Day book | Money in and out by day, with totals by method and by person. CSV is a voucher list for the accountant. |
| Accounts → Income & expense | Salaries, bills, donations and other money that is not a student fee. Entries are cancelled, never deleted. |
| Accounts → Fee statement | One student's bills, concessions, late fees, payments and reversals with a running balance. |
| Accounts → Fee heads | Amount billed under each head, for bills issued between two dates. |
| Accounts → Dues by age | Unpaid fees by class: not yet due, 1–30, 31–60, 61–90 and over 90 days late. |
| Accounts → Registers | Concessions, late fees, cancelled bills and reversed payments, with reasons. |
| Invoice → Reverse | Wrong entry, bounced cheque or refund. The receipt number stays on record. |
| Reports | Attendance, fee collection, defaulters (as before). |

Permissions: `reports.read` to view, `fees.write` to add entries and reverse payments.

## Platform side

| Screen | What it shows |
|---|---|
| Revenue & GST → Received | Plan money actually received, by month and plan. Test payments are not counted. |
| Revenue & GST → GST register | Every tax invoice with CGST, SGST and IGST, and its PDF. |
| Revenue & GST → Renewals | Schools whose paid period ends within 60 days or is over. |
| School → Record payment | Cheque, bank transfer, UPI or cash for a plan. Extends the school and raises the tax invoice. |
| Usage & billing | An estimate at today's student count (not money received). |

## What is not there

- **No double-entry ledger, balance sheet or opening balances.** The day book and totals are a cash record.
- **No payroll:** salary is an expense entry; no pay slips, PF, ESI or TDS.
- **No direct Tally import.** The day book CSV is for the accountant to enter or convert.
- **Refunds are recorded, not sent.** Return the money in the gateway or by hand, then record it. A refund is for the whole payment, not a part of it.
- **A part payment is not split between fee heads.**
- **No advance or wallet balance, and no carry-forward** of dues into a new academic year as a separate opening entry.
- **Platform:** no credit notes, no school GSTIN field on tax invoices, no proration when a school changes plan mid-term, no platform expense book.
- Have a chartered accountant check the tax invoice format, SAC code, tax split, and the dating of invoices raised late.
