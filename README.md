# WashFlow

Multi-branch car wash operations SaaS for Kenya. Currency: KES.

## Stack
- React + TypeScript + Vite
- Supabase PostgreSQL, Auth and Row Level Security
- Vercel hosting

## Current status
This repository is the initial application foundation. The current screen is a prototype and uses sample in-memory records. It is not connected to Supabase and must not be used for real transactions yet.

## Local development
```bash
npm install
cp .env.example .env.local
npm run dev
```

## Environment
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

Only the Supabase publishable key belongs in browser code. Never expose service-role keys or payment credentials.

## Product workflow
Cashier registers and prices a vehicle; attendant starts and completes the wash; cashier confirms handover. Financial and lifecycle operations must be enforced server-side and audited.
