/**
 * Cloud sync between the patient's phone and the caretaker's phone.
 *
 * Loads the real browser scripts (storage, medicine, auth, care, sync) into two
 * separate VM contexts, each with its own localStorage, and connects them through
 * an in-memory stand-in for Firestore that behaves like it does for us:
 * set-by-id writes, and async snapshot callbacks (including our own writes).
 *
 * Run: node --test test/sync.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const SCRIPTS = ['js/storage.js', 'js/medicine.js', 'js/auth.js', 'js/care.js', 'js/sync.js']
    .map(f => [f, fs.readFileSync(path.join(ROOT, f), 'utf8')]);

const tick = () => new Promise(r => setTimeout(r, 0));
async function settle() { for (let i = 0; i < 6; i++) await tick(); }

/** Shared fake cloud: one household. */
function makeCloud() {
    const store = { medicines: new Map(), alerts: new Map(), history: new Map(), profile: null };
    const subs = new Set();
    const notify = () => setTimeout(() => {
        const snap = {
            medicines: [...store.medicines.values()].map(v => structuredClone(v)),
            alerts: [...store.alerts.values()].sort((a, b) => b.createdAt - a.createdAt).slice(0, 30).map(v => structuredClone(v)),
            history: [...store.history.values()].sort((a, b) => b.createdAt - a.createdAt).slice(0, 100).map(v => structuredClone(v)),
            profile: store.profile && structuredClone(store.profile)
        };
        subs.forEach(h => {
            h.medicines(snap.medicines);
            h.alerts(snap.alerts);
            h.history(snap.history);
            if (snap.profile) h.profile(snap.profile);
        });
    }, 0);
    const put = (map, obj) => { map.set(obj.id, structuredClone(obj)); notify(); return Promise.resolve(); };

    return {
        store,
        factory: async () => ({
            pull: async () => ({ medicines: [...store.medicines.values()].map(v => structuredClone(v)), profile: store.profile }),
            putMedicine: m => put(store.medicines, m),
            deleteMedicine: id => { store.medicines.delete(id); notify(); return Promise.resolve(); },
            putAlert: a => put(store.alerts, a),
            putHistory: h => put(store.history, h),
            putProfile: p => { store.profile = structuredClone(p); notify(); return Promise.resolve(); },
            subscribe(h) { subs.add(h); notify(); return () => subs.delete(h); }
        })
    };
}

/** One phone: its own localStorage and window, running the real app scripts. */
function makePhone(now) {
    const data = new Map();
    const localStorage = {
        getItem: k => (data.has(k) ? data.get(k) : null),
        setItem: (k, v) => data.set(k, String(v)),
        removeItem: k => data.delete(k),
        clear: () => data.clear()
    };
    const events = new EventTarget();
    const RealDate = Date;
    class FakeDate extends RealDate {
        constructor(...args) { super(...(args.length ? args : [now.value])); }
        static now() { return now.value; }
    }
    const ctx = vm.createContext({
        localStorage, console, crypto, structuredClone, setTimeout, clearTimeout,
        Event, CustomEvent, EventTarget, URL, Date: FakeDate
    });
    vm.runInContext(`
        globalThis.window = globalThis;
        globalThis.addEventListener = (...a) => __events.addEventListener(...a);
        globalThis.removeEventListener = (...a) => __events.removeEventListener(...a);
        globalThis.dispatchEvent = (e) => __events.dispatchEvent(e);
    `, Object.assign(ctx, { __events: events }));
    SCRIPTS.forEach(([file, src]) => vm.runInContext(src, ctx, { filename: file }));
    vm.runInContext('StorageManager.checkDateReset(); MedicineManager.init(); Care.ensureFields();', ctx);

    const storageEvents = [];
    events.addEventListener('storage', e => storageEvents.push(e.key));
    const run = code => vm.runInContext(code, ctx);
    return {
        run,
        storageEvents,
        meds: () => JSON.parse(localStorage.getItem('smartmed_medicines')),
        alerts: () => JSON.parse(localStorage.getItem('smartmed_notifications') || '[]'),
        history: () => JSON.parse(localStorage.getItem('smartmed_history') || '[]'),
        profile: () => run('Auth.getProfile()'),
        /** What the pages do on a storage event: re-read medicines into memory. */
        refresh: () => run('Care.reload()'),
        connect: async (cloud, code = 'TESTCODE') => {
            ctx.__factory = cloud.factory;
            run(`CloudSync.setCode(${JSON.stringify(code)})`);
            await run('CloudSync.init(__factory)');
            await settle();
            return run('CloudSync.status');
        }
    };
}

function morning(hh, mm) {
    return new Date(2026, 11, 2, hh, mm).getTime();
}

test('caretaker sets up, patient joins: same medicines, caretaker PIN stays local', async () => {
    const now = { value: morning(7, 0) };
    const cloud = makeCloud();
    const caretaker = makePhone(now);
    const patient = makePhone(now);

    caretaker.run(`const p = Auth.getProfile(); p.patientName = 'Lakshmi Ammamma'; p.caretakerPin = '9876'; p.language = 'te'; Auth.saveProfile(p);`);
    caretaker.run(`MedicineManager.markTaken('med-2')`); // a local change made before connecting

    assert.equal(await caretaker.connect(cloud), 'on');
    assert.equal(cloud.store.medicines.size, 8, 'caretaker uploads its medicines to an empty household');
    assert.equal(cloud.store.profile.caretakerPin, undefined, 'PIN is never uploaded');

    // Patient phone starts with its own default data, then joins.
    patient.run(`MedicineManager.markTaken('med-1')`);
    assert.equal(await patient.connect(cloud), 'on');

    assert.deepEqual(
        patient.meds().map(m => [m.id, m.status]),
        caretaker.meds().map(m => [m.id, m.status]),
        'cloud copy wins when joining an existing household'
    );
    assert.equal(patient.profile().patientName, 'Lakshmi Ammamma');
    assert.equal(patient.profile().language, 'te', 'patient screen language follows the caretaker');
    assert.equal(patient.profile().caretakerPin, '1234', "patient phone keeps its own PIN, not the caretaker's");
});

test('patient takes a dose: caretaker gets the status, history and a fresh alert', async () => {
    const now = { value: morning(8, 5) };
    const cloud = makeCloud();
    const caretaker = makePhone(now);
    const patient = makePhone(now);
    await caretaker.connect(cloud);
    await patient.connect(cloud);
    caretaker.storageEvents.length = 0;

    patient.refresh();
    patient.run(`
        MedicineManager.markTaken('med-1');
        Care.alertCaretaker('success', '✅ Medicine taken', 'took Medicine 01');
    `);
    await settle();

    assert.equal(caretaker.meds().find(m => m.id === 'med-1').status, 'Taken');
    assert.ok(caretaker.history().some(h => h.name === 'Metformin' && h.status === 'Taken'));
    const alert = caretaker.alerts().find(a => a.title === '✅ Medicine taken');
    assert.ok(alert, 'alert reached the caretaker');
    assert.equal(alert.read, false, 'recent alert arrives unread');
    assert.ok(caretaker.storageEvents.includes('smartmed_notifications'), 'page is told to refresh');
    assert.ok(caretaker.storageEvents.includes('smartmed_medicines'));
});

test('caretaker edits the schedule: patient phone gets new and deleted medicines', async () => {
    const now = { value: morning(9, 0) };
    const cloud = makeCloud();
    const caretaker = makePhone(now);
    const patient = makePhone(now);
    await caretaker.connect(cloud);
    await patient.connect(cloud);

    caretaker.run(`
        MedicineManager.add({ name: 'Vitamin B12', rfid: 'b12', quantity: 10, session: 'Noon',
                              beforeFood: false, reminderTime: '13:00', slot: 9, dose: '2 tablets' });
        MedicineManager.delete('med-8');
    `);
    await settle();

    const meds = patient.meds();
    const b12 = meds.find(m => m.name === 'Vitamin B12');
    assert.ok(b12, 'new medicine arrived');
    assert.equal(b12.dose, '2 tablets');
    assert.equal(b12.slot, 9);
    assert.ok(!meds.some(m => m.id === 'med-8'), 'deleted medicine is gone');
    assert.equal(cloud.store.medicines.size, 8);
});

test('both phones detect the same missed dose: one alert, one history entry', async () => {
    const now = { value: morning(7, 0) };
    const cloud = makeCloud();
    const caretaker = makePhone(now);
    const patient = makePhone(now);
    await caretaker.connect(cloud);
    await patient.connect(cloud);

    now.value = morning(8, 45); // morning doses (08:00) are now 45 min late, grace is 30
    // Both run the check before either hears from the other.
    patient.run('Care.checkMissed()');
    caretaker.run('Care.checkMissed()');
    await settle();
    patient.refresh();
    caretaker.refresh();
    patient.run('Care.checkMissed()');
    caretaker.run('Care.checkMissed()');
    await settle();

    const missedAlerts = [...cloud.store.alerts.values()].filter(a => a.title === '🚨 Medicine MISSED');
    assert.equal(missedAlerts.length, 1, 'one morning MISSED alert, not one per phone');
    const missedLogs = [...cloud.store.history.values()].filter(h => h.status === 'Missed');
    assert.equal(missedLogs.length, 4, 'one log per morning medicine');
    assert.equal(caretaker.alerts().filter(a => a.title === '🚨 Medicine MISSED').length, 1);
    assert.equal(patient.alerts().filter(a => a.title === '🚨 Medicine MISSED').length, 1);
});

test("next day: yesterday's statuses from the cloud reset to Pending", async () => {
    const now = { value: morning(21, 0) };
    const cloud = makeCloud();
    const caretaker = makePhone(now);
    await caretaker.connect(cloud);
    caretaker.run(`MedicineManager.markTaken('med-6')`);
    await settle();

    // Patient phone opens the app the next morning and joins.
    now.value = new Date(2026, 11, 3, 7, 0).getTime();
    const patient = makePhone(now);
    await patient.connect(cloud);
    patient.refresh(); // what the page does on the storage event

    assert.equal(patient.meds().find(m => m.id === 'med-6').status, 'Pending');
    await settle();
    assert.equal(cloud.store.medicines.get('med-6').status, 'Pending', 'reset is pushed back up');
});

test('old alerts pulled on first connect arrive already read', async () => {
    const now = { value: morning(8, 0) };
    const cloud = makeCloud();
    const patient = makePhone(now);
    await patient.connect(cloud);
    patient.run(`Care.alertCaretaker('success', 'old one', 'from an hour ago')`);
    await settle();

    now.value = morning(9, 0);
    const caretaker = makePhone(now);
    await caretaker.connect(cloud);
    const old = caretaker.alerts().find(a => a.title === 'old one');
    assert.ok(old);
    assert.equal(old.read, true);
});

test('no care code or no Firebase keys: app stays local and does not throw', async () => {
    const now = { value: morning(8, 0) };
    const phone = makePhone(now);
    await phone.run('CloudSync.init(async () => null)');
    assert.equal(phone.run('CloudSync.status'), 'off', 'no code saved');

    phone.run(`CloudSync.setCode('abc-123')`);
    assert.equal(phone.run('CloudSync.getCode()'), 'ABC123');
    await phone.run('CloudSync.init(async () => null)');
    assert.equal(phone.run('CloudSync.status'), 'not-configured');

    phone.run(`MedicineManager.markTaken('med-1')`); // hooks are no-ops when not connected
    assert.equal(phone.meds().find(m => m.id === 'med-1').status, 'Taken');
});
