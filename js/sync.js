/**
 * Smart Medicine Management System - Cloud sync (patients' phones <-> caretaker's phone)
 *
 * Everything hangs off the Caretaker ID. Supabase tables (supabase/schema.sql):
 *
 *   caretakers       code (= Caretaker ID), name, gender, conditions   - one per login
 *   patients         id, caretaker_code, profile
 *   medicines        patient_id, id, data
 *   history          patient_id, id, data (dose log)
 *   alerts           caretaker_code, id, patient_id, data   (from all patients)
 *   patient_devices  which patient's phone may read which patient
 *
 * Caretakers log in with email + password. Patients' phones use an anonymous
 * session and are linked to their patient once with the Caretaker ID.
 *
 * A patient's phone syncs its own patient. The caretaker's phone syncs the
 * patient it is showing, the list of all its patients, and every alert.
 *
 * localStorage stays the working copy, so the app keeps running offline.
 *  - Local writes call the on*() hooks below, which push to the cloud.
 *  - Remote changes are written to localStorage and replayed as a 'storage'
 *    event, the same event the pages already use to refresh between tabs.
 *
 * Sync stays off until supabase-config.js has real keys.
 */

const CloudSync = {
    MAX_ALERTS: 30,
    MAX_HISTORY: 200,
    RECENT_MS: 5 * 60 * 1000,

    adapter: null,
    factory: null,
    connected: false,
    status: 'off',        // off | connecting | on | not-configured | error
    statusDetail: '',
    synced: {},           // medicine id -> stable JSON last seen in the cloud
    ids: { caretakerId: null, patientId: null },

    setStatus(status, detail = '') {
        this.status = status;
        this.statusDetail = detail;
        window.dispatchEvent(new CustomEvent('sync-status', { detail: { status, detail } }));
    },

    isCaretaker() {
        return Auth.role() === 'caretaker';
    },

    // ───────────── lifecycle ─────────────

    /**
     * Connect for the active caretaker / patient. `adapterFactory({ caretakerId, patientId })`
     * is injectable for tests; by default it is Firestore. A factory returning null means
     * "not configured".
     */
    async init(adapterFactory) {
        this.stop();
        if (adapterFactory) this.factory = adapterFactory;
        const ids = { caretakerId: Auth.activeCaretakerId(), patientId: Auth.activePatientId() };
        if (!ids.caretakerId) {
            this.setStatus('off');
            return;
        }
        this.ids = ids;
        this.setStatus('connecting');
        try {
            const adapter = await (this.factory || this.supabaseAdapter)(ids);
            if (!adapter) {
                this.setStatus('not-configured', 'Add your Supabase keys to supabase-config.js');
                return;
            }
            this.adapter = adapter;
            await this.initialSync();
            this.unsubscribe = adapter.subscribe({
                medicines: list => this.applyMedicines(list),
                history: list => this.applyHistory(list),
                profile: p => this.applyProfile(p),
                alerts: list => this.applyAlerts(list),
                patients: list => this.applyPatients(list),
                error: err => this.setStatus('error', String(err && err.message || err))
            }, { alerts: this.isCaretaker() ? 'all' : 'patient', patients: this.isCaretaker() });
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

    /**
     * Patients under a Caretaker ID (the patient's "enter your caretaker's ID" screen).
     * Resolves null when it cannot be checked (Supabase not set up or offline).
     */
    async findPatients(caretakerId) {
        try {
            const adapter = await (this.factory || this.supabaseAdapter)({ caretakerId, patientId: null });
            if (!adapter) return null;
            const profiles = await adapter.listPatients();
            return profiles.map(p => Auth.patientSummary(p));
        } catch (err) {
            console.error('Could not look up caretaker', err);
            return null;
        }
    },

    /** First connection: the cloud wins where it has data, otherwise this phone's data is uploaded. */
    async initialSync() {
        const remote = await this.adapter.pull();

        if (this.isCaretaker()) {
            const account = Auth.getCaretaker();
            if (!remote.caretaker) await this.adapter.putCaretaker(this.publicCaretaker(account));
            this.applyPatients(remote.patients || []);
        }

        if (!this.ids.patientId) return;

        // The patient row first: the database only accepts medicines for a patient that exists.
        if (remote.profile) {
            this.applyProfile(remote.profile);
        } else if (this.isCaretaker()) {
            // Only the caretaker creates a patient; a patient phone never invents one.
            await this.adapter.putProfile(this.clean(Auth.getProfile()));
        }

        if (remote.medicines.length) {
            this.applyMedicines(remote.medicines);
        } else {
            const local = StorageManager.getMedicines() || [];
            this.synced = {};
            this.uploadError = null;
            await Promise.all(local.map(med => this.putMedicine(med)));
            // If the upload failed, stop here: going live now would replace this phone's
            // medicines with the cloud's empty list.
            if (this.uploadError) throw this.uploadError;
        }

        // Upload alerts/history this phone already has; set() by id makes repeats harmless.
        const alerts = this.readJson(Care.NOTIF_KEY, [])
            .filter(a => a.fromPatient && a.patientId === this.ids.patientId);
        const history = StorageManager.getHistory().slice(0, 50);
        await Promise.all([
            ...alerts.map(a => this.adapter.putAlert(this.clean(a))),
            ...history.map(h => this.adapter.putHistory(this.clean({ createdAt: Date.now(), ...h })))
        ]);
    },

    // ───────────── local -> cloud ─────────────

    onLocalMedicines(meds) {
        if (!this.connected || !this.ids.patientId) return;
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
        if (!this.connected || !this.ids.patientId) return;
        this.adapter.putHistory(this.clean(entry)).catch(e => this.writeFailed(e));
    },

    onLocalAlert(alert) {
        if (!this.connected) return;
        this.adapter.putAlert(this.clean(alert)).catch(e => this.writeFailed(e));
    },

    onLocalProfile(profile) {
        if (!this.connected || !this.ids.patientId || profile.id !== this.ids.patientId) return;
        this.adapter.putProfile(this.clean(profile)).catch(e => this.writeFailed(e));
    },

    onLocalCaretaker(account) {
        if (!this.connected || !this.isCaretaker() || !account) return;
        this.adapter.putCaretaker(this.publicCaretaker(account)).catch(e => this.writeFailed(e));
    },

    writeFailed(err) {
        this.uploadError = err;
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
        const id = this.ids.patientId;
        const local = Auth.getProfile(id);
        const merged = { ...local, ...this.clean(remote), id };
        if (this.stable(merged) === this.stable(local)) return;
        this.writeRaw(Auth.scopedKey('smartmed_profile', id), merged);
        // Keep the patient phone's saved name in step (shown on the login page).
        if (Auth.role() === 'patient') {
            const link = Auth.getLink();
            if (link && link.patientName !== merged.patientName) {
                this.writeRaw(Auth.LINK_KEY, { ...link, patientName: merged.patientName });
            }
        }
        this.emit(Auth.scopedKey('smartmed_profile', id));
    },

    /** Caretaker phone: every patient under this Caretaker ID (e.g. added on another phone). */
    applyPatients(profiles) {
        const account = Auth.getCaretaker();
        if (!account || !profiles.length) return;
        let changed = false;
        profiles.forEach(p => {
            if (!p || !p.id) return;
            const summary = Auth.patientSummary(p);
            const idx = account.patients.findIndex(s => s.id === p.id);
            if (idx < 0) account.patients.push(summary);
            else if (this.stable(account.patients[idx]) !== this.stable(summary)) account.patients[idx] = summary;
            else return;
            changed = true;
            if (p.id !== this.ids.patientId) this.writeRaw(Auth.scopedKey('smartmed_profile', p.id), this.clean(p));
        });
        if (!account.activePatientId && account.patients.length) {
            account.activePatientId = account.patients[0].id;
            changed = true;
        }
        if (!changed) return;
        this.writeRaw(Auth.CARETAKER_KEY, account);
        this.emit(Auth.CARETAKER_KEY);
    },

    // ───────────── helpers ─────────────

    /** What other phones may see of the caretaker: never the PIN. */
    publicCaretaker(account) {
        const { id, name, gender, conditions } = account || {};
        return this.clean({ id, name, gender, conditions, updatedAt: Date.now() });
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

    // ───────────── Supabase ─────────────

    /** Shared Supabase client, or null when supabase-config.js has no keys. */
    client() {
        if (!this._client) {
            this._client = (async () => {
                const cfg = await import(new URL('supabase-config.js', document.baseURI).href);
                if (!cfg.isConfigured) return null;
                const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
                return createClient(cfg.supabaseUrl, cfg.supabaseKey, {
                    auth: { persistSession: true, autoRefreshToken: true }
                });
            })().catch(err => {
                this._client = null;
                throw err;
            });
        }
        return this._client;
    },

    /** Friendlier text for the errors people actually hit. */
    explain(error) {
        const msg = String(error && (error.message || error.error_description) || error);
        if (/Invalid login credentials/i.test(msg)) return 'Wrong email or password.';
        if (/already registered|already been registered/i.test(msg)) return 'This email already has an account. Log in instead.';
        if (/Anonymous sign-ins are disabled/i.test(msg)) return 'Patient phones need "Allow anonymous sign-ins" turned on in Supabase (Authentication → Sign In / Providers).';
        if (/Email not confirmed/i.test(msg)) return 'Please confirm your email first (check your inbox), then log in.';
        if (/relation .* does not exist|Could not find the table/i.test(msg)) return 'The database is not set up yet: run supabase/schema.sql in the Supabase SQL Editor.';
        if (/Password should be/i.test(msg)) return 'Password must be at least 6 characters.';
        if (/Failed to fetch|NetworkError/i.test(msg)) return 'No internet connection. Please try again.';
        return msg;
    },

    /** Caretaker sign-up: email + password, then a caretaker row with a new Caretaker ID. */
    async register({ email, password, name, gender, conditions }) {
        const sb = await this.client();
        if (!sb) throw new Error('Supabase is not set up (supabase-config.js).');
        const { data, error } = await sb.auth.signUp({ email, password, options: { data: { name } } });
        if (error) throw new Error(this.explain(error));
        if (!data.session) throw new Error('Account created. Please confirm your email (check your inbox), then log in.');
        for (let attempt = 0; attempt < 3; attempt++) {
            const row = { code: Auth.newId(), name, gender, conditions };
            const res = await sb.from('caretakers').insert(row).select().single();
            if (!res.error) return res.data;
            if (res.error.code !== '23505') throw new Error(this.explain(res.error));   // 23505 = ID already used, try another
        }
        throw new Error('Could not create a Caretaker ID. Please try again.');
    },

    /** Caretaker login: returns their caretaker row (with the Caretaker ID). */
    async login(email, password) {
        const sb = await this.client();
        if (!sb) throw new Error('Supabase is not set up (supabase-config.js).');
        const { data, error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw new Error(this.explain(error));
        const res = await sb.from('caretakers').select('*').eq('user_id', data.user.id).maybeSingle();
        if (res.error) throw new Error(this.explain(res.error));
        if (!res.data) throw new Error('This email has no caretaker account yet. Choose "Create account".');
        return res.data;
    },

    async currentEmail() {
        const sb = await this.client().catch(() => null);
        if (!sb) return null;
        const { data } = await sb.auth.getSession();
        return data.session && !data.session.user.is_anonymous ? data.session.user.email : null;
    },

    async changePassword(password) {
        const sb = await this.client();
        const { error } = await sb.auth.updateUser({ password });
        if (error) throw new Error(this.explain(error));
    },

    async signOut() {
        this.stop();
        const sb = await this.client().catch(() => null);
        if (sb) await sb.auth.signOut().catch(() => { });
    },

    /** Patient phones have no password: they use an anonymous Supabase session. */
    async ensureSession(sb) {
        const { data } = await sb.auth.getSession();
        if (data.session) return data.session;
        if (Auth.role() === 'caretaker') throw new Error('Please log in again.');
        const res = await sb.auth.signInAnonymously();
        if (res.error) throw new Error(this.explain(res.error));
        return res.data.session;
    },

    /**
     * Patient phone: link this phone to one patient. true = linked, false = that
     * patient is not under this Caretaker ID, null = cloud not set up (works locally).
     */
    async linkPatient(caretakerId, patientId) {
        const sb = await this.client();
        if (!sb) return null;
        await this.ensureSession(sb);
        const { data, error } = await sb.rpc('link_patient', { c: caretakerId, p: patientId });
        if (error) throw new Error(this.explain(error));
        return data === true;
    },

    async supabaseAdapter({ caretakerId: cid, patientId: pid }) {
        const sb = await CloudSync.client();
        if (!sb) return null;
        await CloudSync.ensureSession(sb);
        const ok = res => {
            if (res.error) throw new Error(CloudSync.explain(res.error));
            return res.data;
        };
        const none = Promise.resolve({ data: null, error: null });
        const profiles = rows => (rows || []).map(r => ({ ...(r.profile || {}), id: r.id }));
        const now = () => new Date().toISOString();

        return {
            async pull() {
                const [care, pats, meds, mine] = await Promise.all([
                    Auth.role() === 'caretaker' ? sb.from('caretakers').select('*').eq('code', cid).maybeSingle() : none,
                    sb.from('patients').select('id, profile').eq('caretaker_code', cid),
                    pid ? sb.from('medicines').select('data').eq('patient_id', pid) : none,
                    pid ? sb.from('patients').select('profile').eq('id', pid).maybeSingle() : none
                ]);
                return {
                    caretaker: ok(care),
                    patients: profiles(ok(pats)),
                    medicines: (ok(meds) || []).map(r => r.data),
                    profile: ok(mine)?.profile || null
                };
            },
            async listPatients() {
                const rows = ok(await sb.rpc('find_patients', { c: cid }));
                return (rows || []).map(r => ({ id: r.id, patientName: r.patient_name }));
            },
            putCaretaker: async d => ok(await sb.from('caretakers')
                .update({ name: d.name, gender: d.gender, conditions: d.conditions || [], updated_at: now() }).eq('code', cid)),
            putMedicine: async m => ok(await sb.from('medicines')
                .upsert({ patient_id: pid, id: m.id, data: m, updated_at: now() })),
            deleteMedicine: async id => ok(await sb.from('medicines').delete().eq('patient_id', pid).eq('id', id)),
            putHistory: async e => ok(await sb.from('history')
                .upsert({ patient_id: pid, id: e.id, data: e, created_at: e.createdAt || Date.now() })),
            putProfile: async p => ok(await sb.from('patients')
                .upsert({ id: pid, caretaker_code: cid, profile: p, updated_at: now() })),
            putAlert: async a => ok(await sb.from('alerts')
                .upsert({ caretaker_code: cid, id: a.id, patient_id: a.patientId || null, data: a, created_at: a.createdAt || Date.now() })),

            subscribe(h, opts) {
                const fail = err => h.error(err);
                const run = fn => () => fn().catch(fail);
                const loads = {
                    medicines: run(async () => h.medicines((ok(await sb.from('medicines').select('data').eq('patient_id', pid)) || []).map(r => r.data))),
                    history: run(async () => h.history((ok(await sb.from('history').select('data')
                        .eq('patient_id', pid).order('created_at', { ascending: false }).limit(100)) || []).map(r => r.data))),
                    profile: run(async () => {
                        const row = ok(await sb.from('patients').select('profile').eq('id', pid).maybeSingle());
                        if (row && row.profile) h.profile(row.profile);
                    }),
                    alerts: run(async () => {
                        let q = sb.from('alerts').select('data').eq('caretaker_code', cid);
                        if (opts.alerts !== 'all') q = q.eq('patient_id', pid);
                        h.alerts((ok(await q.order('created_at', { ascending: false }).limit(CloudSync.MAX_ALERTS)) || []).map(r => r.data));
                    }),
                    patients: run(async () => h.patients(profiles(ok(await sb.from('patients').select('id, profile').eq('caretaker_code', cid)))))
                };
                // Several changes often arrive together: reload each list at most every 300 ms.
                const timers = {};
                const soon = name => () => {
                    clearTimeout(timers[name]);
                    timers[name] = setTimeout(loads[name], 300);
                };

                const active = [];
                const channel = sb.channel(`smartmed-${cid}-${pid || 'all'}-${Math.random().toString(36).slice(2, 8)}`);
                const listen = (table, filter, name) => {
                    channel.on('postgres_changes', { event: '*', schema: 'public', table, ...(filter ? { filter } : {}) }, soon(name));
                    active.push(name);
                };
                if (pid) {
                    listen('medicines', `patient_id=eq.${pid}`, 'medicines');
                    listen('history', `patient_id=eq.${pid}`, 'history');
                    listen('patients', `id=eq.${pid}`, 'profile');
                }
                if (opts.alerts === 'all' || pid) listen('alerts', `caretaker_code=eq.${cid}`, 'alerts');
                if (opts.patients) listen('patients', `caretaker_code=eq.${cid}`, 'patients');
                // A deleted medicine arrives without a filter match, so also reload medicines on any delete.
                if (pid) channel.on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'medicines' }, soon('medicines'));
                channel.subscribe((status, err) => {
                    if (status === 'CHANNEL_ERROR') fail(err || new Error('Live updates failed'));
                });

                [...new Set(active)].forEach(name => loads[name]());
                return () => {
                    Object.values(timers).forEach(clearTimeout);
                    sb.removeChannel(channel);
                };
            }
        };
    }
};

window.CloudSync = CloudSync;
