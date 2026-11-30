# SMS templates to register on DLT

Register each wording exactly, under the same sender ID as the OTP template, as a **service / transactional** template. After approval, paste the approved text (or, for Fast2SMS, its message ID) under Platform Admin → Integrations → SMS. A school then switches on the messages it wants under Settings → Notifications.

Until a template is entered, that message is not sent by a real provider.

| Message | Wording to register | Blanks, in order |
|---|---|---|
| Absent | Dear Parent, {#var#} was marked absent on {#var#}. Please contact {#var#} if this is wrong. | student, date, school |
| Fee reminder | Dear Parent, fee of {#var#} for {#var#} is due on {#var#}. {#var#} | amount, student, date, school |
| Fee receipt | Dear Parent, we received {#var#} for {#var#}. Receipt {#var#}. {#var#} | amount, student, receipt, school |
| New parent login | Dear Parent, see {#var#} on the {#var#} parent app. Sign in with this mobile number: {#var#} | student, school, web address |
| Urgent notice | Notice: {#var#}. Please open the parent app for details. {#var#} | title, school |

- Each blank carries at most 30 characters; longer names are cut. The web address is not cut: operators usually require it to be whitelisted.
- Amounts are written as "Rs." so that the message stays a plain-text SMS.
- The operator may ask for changes. Paste whatever is finally approved, keeping the blanks in the same order.
- The number of parent SMS sent this month per school is shown under Usage & billing.
