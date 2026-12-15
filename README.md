# WashFlow

Multi-branch car wash operations platform for Kenya. Currency: KES.

## Stack
- React + TypeScript + Vite
- Supabase Auth, PostgreSQL, Row Level Security and Edge Functions
- Vercel hosting

## Phase 2 implementation

- Email/password authentication and owner workspace onboarding.
- Business and branch membership access control.
- Three operational roles: admin (owner/admin), cashier and attendant.
- Admin-configured service catalogue with fixed default prices.
- POS supports multiple service line items and quantities per vehicle.
- Per-service price override is only available when enabled by an admin; the cashier must provide a reason and the override is recorded.
- Job creation uses a client request ID for duplicate prevention.
- Cashier can optionally assign an attendant during job creation.
- Attendants can start and complete jobs assigned to them.
- Cashier can record cash, bank, card and credit payments. M-Pesa uses a server-side Safaricom Daraja sandbox STK Push; payments remain pending until a validated callback confirms or rejects them.
- M-Pesa sandbox credentials are stored only as Supabase Edge Function secrets. The browser never receives Daraja consumer secrets or passkeys.
- Admin can create branches and invite cashier/attendant accounts through a JWT-protected Supabase Edge Function.

## Important status

This is an actively developed V2 foundation, not yet production-ready. The following remain to be implemented and tested before live use:
- Full branch-to-branch user assignment and audited reassignment UI.
- Live Daraja production onboarding, STK Query fallback and end-to-end sandbox validation with the customer's own sandbox app.
- Inventory item register, stock movements, branch attendance register, expense recording and branch reporting UI.
- Offline IndexedDB queue and conflict-safe synchronization.
- Automated unit, RLS, integration and browser end-to-end tests.
- Quick-access PIN login (separate from staff account passwords) and its rate limiting/security review.
- Production onboarding and operational security review.

Do not use for live financial transactions until these items are complete and tested.

## Local development

```bash
npm install
cp .env.example .env.local
npm run dev
```

## Environment

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY` (or the Supabase publishable key)

Only the public/publishable key belongs in browser code. Never expose service-role keys, M-Pesa credentials or other server secrets in VITE_ variables.

## Workflow

1. Cashier registers a vehicle and selects one or more services.
2. The system calculates and snapshots the price for each service.
3. Cashier assigns an attendant or leaves the job in the queue.
4. Assigned attendant starts and completes the wash.
5. Cashier records payment and confirms handover.
6. All sensitive state changes are handled by database functions and written to audit/event records.


## M-Pesa sandbox setup (test only)

Create a Daraja sandbox app in the Safaricom developer portal and enable the Lipa Na M-Pesa Online / STK Push product. Use the sandbox shortcode and passkey shown for that app; do not copy production credentials into this project.

Add these secrets in Supabase Dashboard → Edge Functions → Secrets for project `fxareacowpnzxxxxwhha`:

- `DARAJA_CONSUMER_KEY`
- `DARAJA_CONSUMER_SECRET`
- `DARAJA_SHORTCODE`
- `DARAJA_PASSKEY`
- `DARAJA_CALLBACK_TOKEN` (generate a long random value; at least 32 characters)

The STK function calls the Daraja sandbox host only. Its callback URL is generated as:
`https://fxareacowpnzxxxxwhha.supabase.co/functions/v1/mpesa-callback?token=<DARAJA_CALLBACK_TOKEN>`

After secrets are saved, the cashier selects M-PESA STK PUSH · SANDBOX, enters the test phone number and amount, then sends the prompt. A payment is only marked confirmed after the callback is matched to the stored CheckoutRequestID and returns ResultCode 0. A callback failure marks the payment failed. Never use production credentials or real customer collections with this test integration.
