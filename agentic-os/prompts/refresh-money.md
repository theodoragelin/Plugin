---
title: Refresh money
description: Reads your accounts, debts, bills and income where you already track them, for the Money page.
---
Refresh the Money page of my dashboard. Find where I already track my money, usually Notion databases such as Accounts, Cards, Liabilities, Recurring Expenses, Income, Expected Income and Monthly Summary, and read them with the connectors I have. Only read. Never pay, move or change anything.

Rules:
- Never guess or work out a missing number. If a balance is unknown, leave out "amount" but keep the row.
- Put the date each number was last updated at its source in "updated".
- Count nothing twice: a card with a balance owed is a debt, not also an account.
- Never write account numbers, card numbers or national ID numbers, here or in the vault.

Write the result to `{{MONEY_FILE}}` as JSON in this shape. Amounts are positive numbers without a currency sign:

{"currency":"NOK",
 "items":[
  {"kind":"account","name":"","amount":0,"updated":"2026-01-31"},
  {"kind":"debt","name":"","amount":0,"monthly":0,"date":"2026-02-15","focus":true,"updated":"2026-01-31"},
  {"kind":"bill","name":"","amount":0,"every":"month","date":"2026-02-01"},
  {"kind":"expected","name":"","amount":0,"date":"2026-02-15"}],
 "months":[{"month":"2026-01","in":0,"out":0}]}

"monthly" is what I pay on that debt each month and "date" is the next payment. Set "focus" on one debt only, the one I am paying off first. "every" is week, month, quarter or year. "months" is money in and out for up to the last 12 whole months; leave out transfers between my own accounts, and leave out a month you only have part of.

Do not write any amounts to the vault. Then tell me in three sentences what you filled in, what is out of date and what you could not find.
