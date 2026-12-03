# SmartMed

Medicine reminders for grandparents, with a caretaker dashboard.

- `index.html`: choose patient or caretaker. Caretakers sign up / log in with email and password. A patient's phone asks for the Caretaker ID once.
- `patient.html`: the simple patient screen: spoken alarms in 9 Indian languages, NFC sleeve scanning, big text / high contrast, flashing alarm for poor hearing, and a "touch any sleeve" mode for blind patients.
- `caretaker.html`: dashboard: patients, medicines, alerts (taken / missed / wrong medicine).

## Setup (Supabase)

1. Create a Supabase project.
2. SQL Editor: paste `supabase/schema.sql` and press Run.
3. Authentication → Sign In / Providers: turn on **Allow anonymous sign-ins** (patients' phones).
4. Put the Project URL and publishable key in `supabase-config.js`. Both are public; never put the service_role key there.

## Run

Serve the folder with any static server, for example `python -m http.server 5500`, and open http://localhost:5500.

## Tests

`npm test` (Node 18+, no install needed).
