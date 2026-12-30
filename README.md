# DihadiMaro (Dihadi Mart)

> *"Naukri.com walon ne reject kiya? Idhar aa bhai!"*  
> Direct-connection daily-wage labour marketplace connecting **Majdoors** (workers) and **Hirers** (individuals & contractors) with zero middlemen.

---

## Key Features

### For Majdoors (Workers)
- **Dihadi Dhundho (Job Feed)**: Browse nearby daily-wage jobs sorted by **Nearby Area** (live GPS) or **Dihadi: High to Low**, with Hirer name, profile photo, verification badge, and work-site photos.
- **Bhaav Lagao (Negotiation)**: Accept the offered wage directly, bring friends along (group apply), or send a counter-offer with extras (Chai, Lunch, Vimal, Cigarette).
- **Dihadi Graph & Live Work Sync**: Track Pending, Accepted, Confirmed, and Completed work with a 3-step live sync bar (`Confirmed → Work Started → Work Completed`) secured by **Dholakpur Security**.
- **Pehchan**: Manage display name, contact phone, email verification, profile photo, language (`English` / `हिन्दी`), completed work history, and received ratings/reviews.

### For Hirers (Individuals & Contractors)
- **Kaam Dalo (Post Job)**: Post daily-wage jobs with voice-to-text description, up to 5 worksite photos, GPS approximate area, worker preference, and automatic `Hirer` / `Contractor (>5 workers)` classification.
- **Applications & Negotiation**: Inspect applicant public profiles & ratings, accept/reject applications, counter-offer, or call directly.
- **Dihadi Graph**: Manage active/open jobs, track workers, mark jobs complete, rate workers, and automatically clean up closed jobs after 24 hours while preserving total posted counts.

### Admin Console
- Moderation dashboard for reviewing safety reports, inspecting users/jobs, suspending/reactivating accounts, and viewing audit logs.

---

## Tech Stack

- **Mobile PWA (`mobile/`)**: React 18, TypeScript, Vite, Lucide Icons, Web Geolocation & Web Speech API.
- **Admin Console (`admin/`)**: React 18, TypeScript, Vite.
- **Backend (`backend/`)**: FastAPI, SQLAlchemy 2.0, MySQL 8.0, Pydantic v2, Pillow (EXIF stripping), Gmail SMTP OTP & Google OAuth2 Sign-In.

---

## Local Setup

### 1. Backend (`backend/`)
```bash
cd backend
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
# Configure .env (DATABASE_URL, SMTP_*, GOOGLE_CLIENT_ID, etc.)
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

### 2. Mobile PWA (`mobile/`)
```bash
cd mobile
npm install
# Configure mobile/.env (VITE_GOOGLE_CLIENT_ID)
npm run dev -- --host 0.0.0.0
```

### 3. Admin Console (`admin/`)
```bash
cd admin
npm install
npm run dev
```

---

## Running Tests

```bash
cd backend
.venv\Scripts\python.exe -m pytest -v
```
