# The Hadi Mart — Development & Setup Guide

Direct-connection daily-wage labour hiring marketplace built strictly from the 14-page product blueprint.

## Stack & Documented Trade-Off (Spec Section 11)
| Layer | Implementation | Trade-Off vs Blueprint Baseline |
| :--- | :--- | :--- |
| **Mobile App** | React 18 + TypeScript + Vite **Mobile-First PWA** (`mobile/`) | Runs immediately with Node 26 (Flutter SDK is not yet installed locally). Provides responsive 320px+ UI, safe-area support, skeleton/empty/error states, installable manifest, and full EN/HI localization. API is client-agnostic so a native Flutter app can connect later with zero backend changes. |
| **Backend API** | Python 3.14 + FastAPI + SQLAlchemy 2.0 + Alembic (`backend/`) | Matches blueprint verbatim. |
| **Database** | SQLite (local dev) + PostgreSQL-compatible Alembic migrations & `docker-compose.yml` (`prod/staging`) | Fast zero-setup local testing; atomic conditional `UPDATE` prevents overbooking on both SQLite and PostgreSQL. |
| **Admin Console** | React + TypeScript (`admin/`) | Matches blueprint verbatim. |

## Brand Vocabulary
- **`Dihadi Dhundho`** *(updated from `Aas-Paas Ka Kaam` per user approval)* — Nearby daily-wage job feed
- **`Roz Ki Mazdoori`** — Daily wage per worker per day (direct payment; no wallet/escrow in MVP)
- **`Bhaav Lagao`** — Structured counteroffer (**Individual Hirer jobs only**; hidden & API-blocked for Contractor jobs)
- **`Kaam Dalo`** — 7-field job posting flow with draft autosave & EXIF-stripped photo upload
- **`Mera Kaam`** — Applications, confirmed bookings (exact address revealed post-confirmation), completion & ratings
- **`Jawab Ka Intezaar`** — Pending application status
- **`Kaam Ki Rating`** — Two-way 1–5 star rating after job completion (`New worker` / `New hirer` below 3 reviews)

## Quick Start (3 Terminals)

### 1. Backend API (Port `8000`)
```powershell
cd backend
.\.venv\Scripts\python.exe scripts\seed.py
.\.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000
```
Interactive OpenAPI docs: `http://localhost:8000/docs`

### 2. Mobile PWA (Port `5173`)
```powershell
cd mobile
npm.cmd run dev
```
Open `http://localhost:5173`

### 3. Admin Console (Port `5174`)
```powershell
cd admin
npm.cmd run dev
```
Open `http://localhost:5174`

## Demo Seed Accounts (Local Dev ONLY)
| Account | Phone | Auth |
| :--- | :--- | :--- |
| Worker (Ramesh Kumar) | `9000000001` | Dev OTP (shown on screen when `DEV_OTP_ECHO=true`) |
| Worker (Sunita Devi) | `9000000002` | Dev OTP |
| Worker (Imran Ansari) | `9000000003` | Dev OTP |
| Individual Hirer (Rajesh Home) | `9000000010` | Dev OTP |
| Contractor Hirer (Shree Ganesh Builders) | `9000000020` | Dev OTP |
| Admin Console (Internal) | `9999990001` | Password: `Admin@Hadi2026` |

## Running Automated Tests
```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest -v
```

## Production PostgreSQL Deployment
1. Copy `.env.example` to `.env`, set a strong random `SECRET_KEY`, set `ENV=production`, `DEV_OTP_ECHO=false`, and configure your PostgreSQL `DATABASE_URL` + real OTP provider (`Firebase Phone Auth` / `MSG91`).
2. Start PostgreSQL and API via Docker Compose:
   ```powershell
   docker compose up --build -d
   ```
3. Run Alembic migrations:
   ```powershell
   alembic upgrade head
   ```
4. Build static bundles for `mobile/` (`npm.cmd run build`) and `admin/` (`npm.cmd run build`) and serve behind HTTPS.
