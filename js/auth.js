/**
 * Smart Medicine Management System - Accounts, roles and per-patient storage
 *
 *  Caretaker account (on the caretaker's phone)
 *    { id, name, gender, conditions, pin, activePatientId, patients: [{ id, patientName, age, gender }] }
 *    `id` is the Caretaker ID. One caretaker can look after many patients.
 *
 *  Patient link (on the patient's phone)
 *    { caretakerId, patientId, patientName, lastUsed }
 *    Asked for once. Asked again only after LINK_EXPIRY_DAYS without using the app.
 *
 *  Patient profile (per patient)
 *    name, age, gender, health conditions, eyesight, hearing, language, alarm settings.
 *
 * Medicines, history and the patient profile are stored per patient
 * (`scopedKey`), so a caretaker can switch between patients on one phone.
 *
 * Caretakers sign in with email + password through Supabase (js/sync.js).
 * The local PIN is only used when Supabase is not set up (offline demo).
 */

const Auth = {
    CARETAKER_KEY: 'smartmed_caretaker',
    LINK_KEY: 'smartmed_patient_link',
    ROLE_PREFIX: 'smartmed_logged_in_',
    LAST_ROLE_KEY: 'smartmed_last_role',
    LINK_EXPIRY_DAYS: 30,

    DEFAULT_PROFILE: {
        patientName: 'Patient',
        age: null,
        gender: '',
        conditions: [],          // e.g. ['diabetes', 'bp'] - see js/health.js
        vision: 'good',          // good | weak | blind
        hearing: 'good',         // good | weak | deaf
        repeatMinutes: 5,        // patient alarm repeats every N minutes until taken
        missedAfterMinutes: 30,  // caretaker gets a MISSED alert after N minutes
        voice: true,             // speak prompts and alarms on the patient screen
        language: 'ta',          // patient screen language, see js/i18n.js
        sampleMeds: false        // start with demo medicines
    },

    // ───────────── which phone / which patient ─────────────

    /** Set by each page: 'patient' on patient.html, 'caretaker' on caretaker.html. */
    role() {
        return window.SMARTMED_ROLE || null;
    },

    activePatientId() {
        if (this.role() === 'caretaker') return this.getCaretaker()?.activePatientId || null;
        if (this.role() === 'patient') return this.getLink()?.patientId || null;
        return null;
    },

    activeCaretakerId() {
        if (this.role() === 'caretaker') return this.getCaretaker()?.id || null;
        if (this.role() === 'patient') return this.getLink()?.caretakerId || null;
        return null;
    },

    /** Storage key for the active patient, e.g. smartmed_medicines__p7k2. */
    scopedKey(base, patientId = this.activePatientId()) {
        return `${base}__${patientId || 'none'}`;
    },

    get PROFILE_KEY() {
        return this.scopedKey('smartmed_profile');
    },

    // ───────────── storage helpers ─────────────

    read(key, fallback = null) {
        try {
            const raw = localStorage.getItem(key);
            return raw ? JSON.parse(raw) : fallback;
        } catch (e) {
            return fallback;
        }
    },

    write(key, value) {
        try {
            if (value === null) localStorage.removeItem(key);
            else localStorage.setItem(key, JSON.stringify(value));
        } catch (e) {
            console.error('Could not save', key, e);
        }
    },

    /** 8 characters, no look-alikes (0/O, 1/I): easy to read out over the phone. */
    newId(length = 8) {
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        const bytes = new Uint8Array(length);
        crypto.getRandomValues(bytes);
        return Array.from(bytes, b => chars[b % chars.length]).join('');
    },

    normalizeId(id) {
        return String(id || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
    },

    formatId(id) {
        const c = this.normalizeId(id);
        return c.length > 4 ? `${c.slice(0, 4)}-${c.slice(4)}` : c;
    },

    // ───────────── caretaker account ─────────────

    getCaretaker() {
        return this.read(this.CARETAKER_KEY);
    },

    saveCaretaker(account) {
        this.write(this.CARETAKER_KEY, account);
        if (window.CloudSync) CloudSync.onLocalCaretaker(account);
    },

    /** New caretaker account. Pass `id` to join an existing Caretaker ID on a new phone. */
    createCaretaker({ name, gender, conditions, pin, id }) {
        const account = {
            id: this.normalizeId(id) || this.newId(),
            name: String(name || '').trim() || 'Caretaker',
            gender: gender || '',
            conditions: conditions || [],
            pin: String(pin),
            activePatientId: null,
            patients: []
        };
        this.write(this.CARETAKER_KEY, account);
        return account;
    },

    /** Add a patient under this caretaker and make them the active one. */
    addPatient(fields) {
        const account = this.getCaretaker();
        if (!account) throw new Error('No caretaker account on this phone');
        const id = 'p' + this.newId(6).toLowerCase();
        // createdAt: doses due before the patient was added are never reported as missed.
        const profile = { ...this.DEFAULT_PROFILE, ...fields, id, createdAt: Date.now() };
        this.write(this.scopedKey('smartmed_profile', id), profile);
        account.patients.push(this.patientSummary(profile));
        account.activePatientId = id;
        this.saveCaretaker(account);
        return profile;
    },

    patientSummary(profile) {
        return { id: profile.id, patientName: profile.patientName, age: profile.age, gender: profile.gender };
    },

    switchPatient(id) {
        const account = this.getCaretaker();
        if (!account || !account.patients.some(p => p.id === id)) return;
        account.activePatientId = id;
        this.write(this.CARETAKER_KEY, account);
    },

    // ───────────── patient link ─────────────

    getLink() {
        return this.read(this.LINK_KEY);
    },

    saveLink(link) {
        this.write(this.LINK_KEY, link ? { ...link, lastUsed: Date.now() } : null);
    },

    /** First time on this phone, or not used for LINK_EXPIRY_DAYS: ask for the Caretaker ID. */
    linkNeeded() {
        const link = this.getLink();
        if (!link || !link.caretakerId || !link.patientId) return 'first';
        const idleDays = (Date.now() - (link.lastUsed || 0)) / 86400000;
        return idleDays > this.LINK_EXPIRY_DAYS ? 'expired' : null;
    },

    /** Called whenever the patient uses the app, so the 30 days count from last use. */
    touchLink() {
        const link = this.getLink();
        if (link) this.saveLink(link);
    },

    /**
     * Patients that belong to a Caretaker ID. Same phone (demo): from the local account.
     * Otherwise from the cloud. Resolves null when it cannot be checked (no Firebase).
     */
    async findPatients(caretakerId) {
        const id = this.normalizeId(caretakerId);
        const cloud = window.CloudSync ? await CloudSync.findPatients(id) : null;
        if (cloud) return cloud;
        // No cloud (or offline): same-phone demo with the caretaker account on this phone.
        const local = this.getCaretaker();
        return local && local.id === id ? local.patients : null;
    },

    // ───────────── patient profile ─────────────

    getProfile(patientId = this.activePatientId()) {
        const stored = this.read(this.scopedKey('smartmed_profile', patientId));
        return { ...this.DEFAULT_PROFILE, ...(stored || {}), id: patientId };
    },

    saveProfile(profile) {
        const id = this.activePatientId();
        this.write(this.scopedKey('smartmed_profile', id), { ...profile, id });
        const account = this.role() === 'caretaker' ? this.getCaretaker() : null;
        if (account) {
            const idx = account.patients.findIndex(p => p.id === id);
            if (idx >= 0) {
                account.patients[idx] = this.patientSummary({ ...profile, id });
                this.write(this.CARETAKER_KEY, account);
            }
        }
        if (window.CloudSync) CloudSync.onLocalProfile({ ...profile, id });
    },

    // ───────────── login state ─────────────

    isLoggedIn(role) {
        try {
            return localStorage.getItem(this.ROLE_PREFIX + role) === '1';
        } catch (e) {
            return false;
        }
    },

    login(role) {
        try {
            localStorage.setItem(this.ROLE_PREFIX + role, '1');
            localStorage.setItem(this.LAST_ROLE_KEY, role);
        } catch (e) { /* ignore */ }
    },

    logout(role) {
        try {
            localStorage.removeItem(this.ROLE_PREFIX + role);
            localStorage.removeItem(this.LAST_ROLE_KEY);
        } catch (e) { /* ignore */ }
        const go = () => { window.location.href = 'index.html'; };
        // Caretakers sign out of Supabase too. A patient's phone keeps its session (it is how the phone stays linked).
        if (role === 'caretaker' && window.CloudSync) CloudSync.signOut().finally(go);
        else go();
    },

    checkPin(pin) {
        const account = this.getCaretaker();
        return !!account && String(pin).trim() === String(account.pin);
    },

    /** Call at the top of a protected page. Sends the user back to login if needed. */
    require(role) {
        const ok = role === 'patient'
            ? this.isLoggedIn('patient') && !this.linkNeeded()
            : this.isLoggedIn('caretaker') && !!this.getCaretaker();
        if (!ok) window.location.replace('index.html?role=' + encodeURIComponent(role));
    }
};

window.Auth = Auth;
