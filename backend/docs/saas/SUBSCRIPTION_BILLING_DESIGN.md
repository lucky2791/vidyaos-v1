# Subscription and billing

## How it works (since Phase 2, 30 Nov 2026)

Two separate kinds of money:

| | School fees (parents → school) | VidyaOS plan (school → Ethersoftex) |
| --- | --- | --- |
| Razorpay account | The school's own, entered under Settings → Online payments | The platform's, under Integrations |
| Webhook | `/api/payments/webhook/razorpay/<school id>`, the school's secret | `/api/payments/webhook/razorpay`, the platform's secret |
| Stored in | `payments` | `signup_orders`, `subscription_payments` |

At onboarding (website registration and the platform console) the school says how parents will pay:

| Choice | Effect |
| --- | --- |
| Online, own Razorpay account | Gateway set to Razorpay; the admin is reminded until the keys are saved |
| Fee counter only | Online payment switched off; saving keys later switches it on |
| Decide later | Nothing changed |

Keys are entered after signing in, never on the public registration form. There is deliberately no "collect through Ethersoftex" choice: holding other people's money is regulated.

Plan states, from `schools.paid_until` (`src/core/subscription.ts`):

| State | When | Effect |
| --- | --- | --- |
| active | no date, or more than 14 days left | Full use |
| expiring | 14 days or less | Banner for those who can pay |
| past_due | after the date, for `SUBSCRIPTION_GRACE_DAYS` (15) | Full use, banner for staff |
| read_only | after that | Read and export only. Still allowed: sign-in, renewing, parents paying fees, notifications, pickup checks and bus trips |

- A school with **no paid-until date never expires** (schools created by hand). Set the date on the school's page in the platform console.
- The plan's student limit applies when a student is admitted, imported or brought back. Existing students are never removed.
- Renewal: amount worked out on the server from active students; a verified payment is applied once; paid time is kept and the new period starts after it. A plan change takes effect at once, with no proration.
- Attendance marked offline on a phone is refused while a school is read-only.

## Still missing

Automatic renewal or mandates, reminders by SMS or email (in-app and push reminders are sent 7 days and 1 day before, the day after, and at read-only), credit notes, refunds, proration. Tax invoices are issued only once the company GSTIN is saved, and need an accountant's check. Plans can leave out modules (Plans & sales).
