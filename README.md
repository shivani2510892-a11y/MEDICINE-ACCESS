# SmartMed: Medicine Reminders for Elderly People

**Live app:** https://shivani2510892-a11y.github.io/MEDICINE-ACCESS/

## Why this project?

Many elderly people take several medicines every day. They often forget a dose, take the wrong one, or take the same one twice. Their children or caretakers usually live or work somewhere else and cannot check on them all the time.

SmartMed helps with both sides:

- **The elderly patient** gets a very simple phone screen. It speaks to them in their own language, shows big text, and tells them which medicine to take and when.
- **The caretaker** (a son, a daughter, a nurse) gets a dashboard. They can add medicines, set alarms, and see straight away whether each dose was **taken** or **missed**, from anywhere.

This project started as a smart-watch (hardware) idea. It is now **software only**, so all you need is a phone.

## How the connection works

SmartMed links one caretaker to their patients:

```
Caretaker (email + password)
   │  gets a private Caretaker ID, e.g. H642SEW2
   │  adds patients and their medicines
   ▼
Supabase cloud (database + login + live updates)
   ▲
   │  the patient's phone enters the Caretaker ID once
   │  and taps their own name. No password needed.
Patient's phone
```

1. The caretaker signs up with email and password and gets a **Caretaker ID**.
2. The caretaker adds a patient, including their age, eyesight, hearing, language and health conditions, and then the medicines.
3. On the patient's phone, someone enters the Caretaker ID once, or opens the setup link the caretaker shares, and taps the patient's name. The phone stays linked; it only asks again if it has not been used for 30 days.
4. When a medicine is due, the patient's phone rings and speaks. When the patient takes it, or misses it, the caretaker's dashboard updates **live**.

One caretaker can look after many patients. Each patient has exactly one caretaker.

## Features

**For the patient (elderly person)**
- Spoken reminders in 9 languages: Tamil, Telugu, Malayalam, Kannada, Hindi, Bengali, Marathi, Gujarati and English.
- NFC scanning: tap the phone on the medicine sleeve to confirm the right medicine. A warning is given for the wrong one.
- Several alarms a day, with important medicines shown first.
- **Poor eyesight:** big text and high contrast.
- **Blind patients:** "touch any sleeve" mode, guided by voice.
- **Poor hearing:** a flashing colour alarm on the screen (kept slow and safe).

**For the caretaker**
- Email and password login.
- A list of patients, each with a health profile.
- Medicines with times, doses, a purpose, and an "important" mark.
- Live alerts: taken, missed, and wrong medicine. Important medicines are flagged sooner.
- A shareable setup link to connect a patient's phone.

## Built with

- **Frontend:** plain HTML, CSS and JavaScript. No framework and no build step.
- **[Supabase](https://supabase.com):**
  - **Auth:** caretakers sign in with email and password; patients' phones use anonymous sign-in.
  - **Postgres database:** tables for caretakers, patients, medicines, history and alerts.
  - **Row Level Security:** a caretaker sees only their own patients, and a patient's phone sees only its own data.
  - **Realtime:** taken and missed updates appear on the dashboard instantly.
- **Web Speech API:** spoken reminders. **Web NFC:** sleeve scanning.
- **GitHub Pages:** hosting.

## Project files

| File | What it is |
|------|------------|
| `index.html` | Start screen: choose patient or caretaker, then log in, sign up or link a phone |
| `patient.html` | The simple patient screen |
| `caretaker.html` | The caretaker dashboard |
| `js/sync.js` | Connection to Supabase (login, linking, cloud sync, live updates) |
| `js/auth.js` | Caretaker account and patient-phone linking |
| `js/care.js` | Missed-dose checks and alerts |
| `js/health.js` | Screen settings from age, eyesight and hearing |
| `js/i18n.js`, `js/voice.js` | Languages and speech |
| `supabase/schema.sql` | Database tables and security rules |
| `supabase-config.js` | Supabase project URL and public key |

## Set up your own copy

1. Create a free project at [supabase.com](https://supabase.com).
2. Open **SQL Editor**, paste in `supabase/schema.sql`, and press **Run**.
3. Go to **Authentication → Sign In / Providers** and turn on **Allow anonymous sign-ins**.
4. Put your Project URL and **publishable** key in `supabase-config.js`. Never put the `service_role` key there.

## Run locally

```
python -m http.server 5500
```

Then open http://localhost:5500.

## Tests

```
npm test
```

This needs Node 18 or newer and nothing else to install.

## Note

The translations should be checked by a native speaker before real use. SmartMed is a reminder tool and does not replace a doctor's advice.
