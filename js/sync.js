/**
 * Smart Medicine Management System - Cloud sync (patient phone <-> caretaker phone)
 *
 * Both phones join the same "care code". Firestore layout:
 *
 *   households/{code}                 { profile: {...}, updatedAt }   (no PIN)
 *   households/{code}/medicines/{id}  one document per medicine schedule entry
 *   households/{code}/alerts/{id}     caretaker alerts (taken / missed / wrong scan)
 *   households/{code}/history/{id}    dose log
 *
 * localStorage stays the working copy, so the app keeps running offline.
 *  - Local writes call the on*() hooks below, which push to the cloud.
 *  - Remote changes are written to localStorage and replayed as a 'storage'
 *    event, the same event the pages already use to refresh between tabs.
 *
 * Sync stays off until firebase-config.js has real keys AND a care code is set.
 */

const CloudSync = {
    CODE_KEY: 'smartmed_care_code',
    MAX_ALERTS: 30,
    MAX_HISTORY: 200,
    RECENT_MS: 5 * 60 * 1000,

    adapter: null,
    connected: false,
    status: 'off',        // off | connecting | on | not-configured | error
    statusDetail: '',
    synced: {},           // medicine id -> stable JSON last seen in the cloud

    // ───────────── care code ─────────────

    getCode() {
        try { return localStorage.getItem(this.CODE_KEY) || ''; } catch (e) { return ''; }
    },

    normalizeCode(code) {
        return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
    },

    setCode(code) {
        const clean = this.normalizeCode(code);
        try {
            if (clean) localStorage.setItem(this.CODE_KEY, clean);
            else localStorage.removeItem(this.CODE_KEY);
        } catch (e) { /* ignore */ }
        return clean;
    },

    /** 8 characters, no look-alikes (0/O, 1/I). Hard to guess, easy to read out. */
    newCode() {
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        const bytes = new Uint8Array(8);
        crypto.getRandomValues(bytes);
        return Array.from(bytes, b => chars[b % chars.length]).join('');
    },

    formatCode(code) {
        const c = this.normalizeCode(code);
        return c.length > 4 ? `${c.slice(0, 4)}-${c.slice(4)}` : c;
    },

    // ───────────── lifecycle ─────────────

    setStatus(status, detail = '') {
        this.status = status;
        this.statusDetail = detail;
        window.dispatchEvent(new CustomEvent('sync-status', { detail: { status, detail } }));
    },

    /**
     * Connect if a care code is saved. `adapterFactory(code)` is injectable for tests;
     * by default it is Firestore. A factory returning null means "not configured".
     */
    async init(adapterFactory) {
        this.stop();
        const code = this.getCode();
        if (!code) {
            this.setStatus('off');
            return;
        }
        this.setStatus('connecting');
        try {
            const adapter = await (adapterFactory || this.firestoreAdapter)(code);
            if (!adapter) {
                this.setStatus('not-configured', 'Add your Firebase keys to firebase-config.js');
                return;
            }
            this.adapter = adapter;
            await this.initialSync();
            this.unsubscribe = adapter.subscribe({
                medicines: list => this.applyMedicines(list),
                alerts: list => this.applyAlerts(list),
                history: list => this.applyHistory(list),
                profile: p => this.applyProfile(p),
                error: err => this.setStatus('error', String(err && err.message || err))
            });
            this.connected = true;
            this.setStatus('on');
        } catch (err) {
            console.error('Cloud sync failed', err);
            this.adapter = null;
            this.connected = false;
            this.setStatus('error', String(err && err.message || err));
        }
    },

    stop() {
        if (this.unsubscribe) {
            try { this.unsubscribe(); } catch (e) { /* ignore */ }
        }
        this.unsubscribe = null;
        this.adapter = null;
        this.connected = false;
        this.synced = {};
    },

    /** First connection: cloud wins if it already has medicines, otherwise upload this phone's. */
    async initialSync() {
        const remote = await this.adapter.pull();

        if (remote.medicines.length) {
            this.applyMedicines(remote.medicines);
        } else {
            const local = StorageManager.getMedicines() || [];
            this.synced = {};
            await Promise.all(local.map(med => this.putMedicine(med)));
        }

        if (remote.profile) {
            this.applyProfile(remote.profile);
        } else {
            await this.adapter.putProfile(this.shareableProfile(Auth.getProfile()));
        }

        // Upload alerts/history this phone already has; set() by id makes repeats harmless.
        const alerts = this.readJson(Care.NOTIF_KEY, []).filter(a => a.fromPatient);
        const history = StorageManager.getHistory().slice(0, 50);
        await Promise.all([
            ...alerts.map(a => this.adapter.putAlert(this.clean(a))),
            ...history.map(h => this.adapter.putHistory(this.clean({ createdAt: Date.now(), ...h })))
        ]);
    },

    // ───────────── local -> cloud ─────────────

    onLocalMedicines(meds) {
        if (!this.connected) return;
        const ids = new Set();
        meds.forEach(med => {
            ids.add(med.id);
            if (this.synced[med.id] !== this.stable(med)) this.putMedicine(med);
        });
        Object.keys(this.synced).forEach(id => {
            if (!ids.has(id)) {
                delete this.synced[id];
                this.adapter.deleteMedicine(id).catch(e => this.writeFailed(e));
            }
        });
    },

    putMedicine(med) {
        const data = this.clean(med);
        this.synced[med.id] = this.stable(data);
        return this.adapter.putMedicine(data).catch(e => this.writeFailed(e));
    },

    onLocalHistory(entry) {
        if (!this.connected) return;
        this.adapter.putHistory(this.clean(entry)).catch(e => this.writeFailed(e));
    },

    onLocalAlert(alert) {
        if (!this.connected) return;
        this.adapter.putAlert(this.clean(alert)).catch(e => this.writeFailed(e));
    },

    onLocalProfile(profile) {
        if (!this.connected) return;
        this.adapter.putProfile(this.shareableProfile(profile)).catch(e => this.writeFailed(e));
    },

    writeFailed(err) {
        console.error('Cloud write failed', err);
        this.setStatus('error', String(err && err.message || err));
    },

    // ───────────── cloud -> local ─────────────

    applyMedicines(list) {
        const sorted = list.map(m => this.clean(m))
            .sort((a, b) => (a.slot || 0) - (b.slot || 0) || String(a.id).localeCompare(String(b.id)));
        this.synced = {};
        sorted.forEach(m => { this.synced[m.id] = this.stable(m); });

        const current = this.readJson(StorageManager.KEYS.MEDICINES, []);
        const same = current.length === sorted.length &&
            current.every(m => this.synced[m.id] === this.stable(m));
        if (same) return;

        this.writeRaw(StorageManager.KEYS.MEDICINES, sorted);
        if (window.MedicineManager) MedicineManager.medicines = sorted;
        this.emit(StorageManager.KEYS.MEDICINES);
    },

    applyAlerts(list) {
        const local = this.readJson(Care.NOTIF_KEY, []);
        const have = new Set(local.map(n => n.id));
        const fresh = list.filter(a => !have.has(a.id)).map(a => ({
            ...a,
            // Old alerts pulled in on first connect should not show as unread.
            read: Date.now() - (a.createdAt || 0) > this.RECENT_MS
        }));
        if (!fresh.length) return;

        const merged = [...fresh, ...local]
            .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
            .slice(0, this.MAX_ALERTS);
        this.writeRaw(Care.NOTIF_KEY, merged);
        this.emit(Care.NOTIF_KEY);
    },

    applyHistory(list) {
        const local = StorageManager.getHistory();
        const have = new Set(local.map(h => h.id));
        const fresh = list.filter(h => !have.has(h.id));
        if (!fresh.length) return;

        const merged = [...fresh, ...local]
            .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
            .slice(0, this.MAX_HISTORY);
        this.writeRaw(StorageManager.KEYS.HISTORY, merged);
        this.emit(StorageManager.KEYS.HISTORY);
    },

    applyProfile(remote) {
        const local = Auth.getProfile();
        // The PIN never leaves the phone it was set on.
        const merged = { ...local, ...this.shareableProfile(remote), caretakerPin: local.caretakerPin };
        if (this.stable(merged) === this.stable(local)) return;
        this.writeRaw(Auth.PROFILE_KEY, merged);
        this.emit(Auth.PROFILE_KEY);
    },

    // ───────────── helpers ─────────────

    shareableProfile(profile) {
        const { caretakerPin, ...rest } = profile || {};
        return this.clean(rest);
    },

    /** Firestore rejects undefined values; JSON round-trip drops them. */
    clean(obj) {
        return JSON.parse(JSON.stringify(obj));
    },

    /** JSON with sorted keys, so key order never counts as a change. */
    stable(value) {
        if (Array.isArray(value)) return '[' + value.map(v => this.stable(v)).join(',') + ']';
        if (value && typeof value === 'object') {
            return '{' + Object.keys(value).sort()
                .filter(k => value[k] !== undefined)
                .map(k => JSON.stringify(k) + ':' + this.stable(value[k])).join(',') + '}';
        }
        return JSON.stringify(value);
    },

    readJson(key, fallback) {
        try {
            const raw = localStorage.getItem(key);
            return raw ? JSON.parse(raw) : fallback;
        } catch (e) { return fallback; }
    },

    /** Direct write that skips the on*() hooks, so cloud data is not echoed back up. */
    writeRaw(key, value) {
        try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* ignore */ }
    },

    /** Same shape as a cross-tab 'storage' event, which the pages already handle. */
    emit(key) {
        const ev = new Event('storage');
        ev.key = key;
        ev.fromCloud = true;
        window.dispatchEvent(ev);
    },

    // ───────────── Firestore adapter ─────────────

    async firestoreAdapter(code) {
        const base = document.baseURI;
        const cfg = await import(new URL('firebase-config.js', base).href);
        if (!cfg.isConfigured) return null;

        const fs = await import('https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js');
        const db = cfg.db;
        const home = fs.doc(db, 'households', code);
        const col = name => fs.collection(db, 'households', code, name);
        const latest = (name, n) => fs.query(col(name), fs.orderBy('createdAt', 'desc'), fs.limit(n));

        return {
            async pull() {
                const [meds, homeSnap] = await Promise.all([fs.getDocs(col('medicines')), fs.getDoc(home)]);
                return {
                    medicines: meds.docs.map(d => d.data()),
                    profile: homeSnap.exists() ? homeSnap.data().profile || null : null
                };
            },
            putMedicine: med => fs.setDoc(fs.doc(col('medicines'), med.id), med),
            deleteMedicine: id => fs.deleteDoc(fs.doc(col('medicines'), id)),
            putAlert: alert => fs.setDoc(fs.doc(col('alerts'), alert.id), alert),
            putHistory: entry => fs.setDoc(fs.doc(col('history'), entry.id), entry),
            putProfile: profile => fs.setDoc(home, { profile, updatedAt: Date.now() }, { merge: true }),
            subscribe(h) {
                const onErr = err => h.error(err);
                const subs = [
                    fs.onSnapshot(col('medicines'), s => h.medicines(s.docs.map(d => d.data())), onErr),
                    fs.onSnapshot(latest('alerts', CloudSync.MAX_ALERTS), s => h.alerts(s.docs.map(d => d.data())), onErr),
                    fs.onSnapshot(latest('history', 100), s => h.history(s.docs.map(d => d.data())), onErr),
                    fs.onSnapshot(home, s => { if (s.exists() && s.data().profile) h.profile(s.data().profile); }, onErr)
                ];
                return () => subs.forEach(unsub => unsub());
            }
        };
    }
};

window.CloudSync = CloudSync;
