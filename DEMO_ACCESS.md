# WashFlow Client Demo Notes

This branch is for controlled client demonstrations only.

## Demo boundaries
- Use synthetic vehicle, customer, employee and payment records.
- Do not enter real customer personal data.
- Do not collect real M-Pesa payments.
- The M-Pesa workflow is sandbox-only and remains pending until a Safaricom sandbox callback is validated.
- Do not use this preview as a production service.

## Suggested demonstration
1. Create the business owner account and first branch.
2. Add a few sample services and prices.
3. Invite one cashier and one attendant using test email accounts.
4. Register a vehicle with two service lines.
5. Show the attendant starting and completing the wash.
6. Show the cashier recording a cash payment and confirming handover.
7. Show the branch inventory, expenses, attendance and reports sections.
8. Demonstrate M-Pesa only after Daraja sandbox credentials have been configured in Supabase Edge Function secrets.
