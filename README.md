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
- Cashier can record cash, bank, card, M-Pesa and credit payments. M-Pesa and credit remain pending until independently confirmed.
- Admin can create branches and invite cashier/attendant accounts through a JWT-protected Supabase Edge Function.

## Important status

This is an actively developed V2 foundation, not yet production-ready. The following remain to be implemented and tested before live use:
- Full branch-to-branch user assignment and audited reassignment UI.
- Payment reconciliation and trusted M-Pesa Daraja callback.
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
