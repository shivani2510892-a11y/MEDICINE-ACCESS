/**
 * Cloud sync between patients' phones and the caretaker's phone.
 *
 * Loads the real browser scripts (auth, health, storage, medicine, care, sync)
 * into separate VM contexts, each with its own localStorage, and connects them
 * through an in-memory stand-in for Firestore that behaves like it does for us:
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
const SCRIPTS = ['js/auth.js', 'js/health.js', 'js/storage.js', 'js/medicine.js', 'js/care.js', 'js/sync.js']
    .map(f => [f, fs.readFileSync(path.join(ROOT, f), 'utf8')]);

const tick = () => new Promise(r => setTimeout(r, 0));
async function settle() { for (let i = 0; i < 8; i++) await tick(); }

const CID = 'CARE2345';
const copy = v => structuredClone(v);

/** Shared fake cloud: caretakers/{cid}/patients/{pid}/..., caretakers/{cid}/alerts. */
function makeCloud() {
    const caretakers = new Map();
    const subs = new Set();
    const home = cid => {
        if (!caretakers.has(cid)) caretakers.set(cid, { doc: null, patients: new Map(), alerts: new Map() });
        return caretakers.get(cid);
    };
    const patient = (cid, pid) => {
        const h = home(cid);
        if (!h.patients.has(pid)) h.patients.set(pid, { profile: null, medicines: new Map(), history: new Map() });
        return h.patients.get(pid);
    };
    const profiles = cid => [...home(cid).patients.entries()]
        .filter(([, p]) => p.profile).map(([id, p]) => ({ ...copy(p.profile), id }));

    let notifies = 0;
    const notify = () => { notifies++; setTimeout(() => subs.forEach(s => s.push()), 0); };

    return {
        get notifies() { return notifies; },
        caretakers,
        patient,
        factory: async ({ caretakerId: cid, patientId: pid }) => ({
            pull: async () => ({
                caretaker: home(cid).doc && copy(home(cid).doc),
                patients: profiles(cid),
                medicines: pid ? [...patient(cid, pid).medicines.values()].map(copy) : [],
                profile: pid && patient(cid, pid).profile ? copy(patient(cid, pid).profile) : null
            }),
            listPatients: async () => profiles(cid),
            putCaretaker: d => { home(cid).doc = { ...(home(cid).doc || {}), ...copy(d) }; notify(); return Promise.resolve(); },
            putMedicine: m => { patient(cid, pid).medicines.set(m.id, copy(m)); notify(); return Promise.resolve(); },
            deleteMedicine: id => { patient(cid, pid).medicines.delete(id); notify(); return Promise.resolve(); },
            putHistory: e => { patient(cid, pid).history.set(e.id, copy(e)); notify(); return Promise.resolve(); },
            putProfile: p => { patient(cid, pid).profile = copy(p); notify(); return Promise.resolve(); },
            putAlert: a => { home(cid).alerts.set(a.id, copy(a)); notify(); return Promise.resolve(); },
            subscribe(h, opts) {
                const s = {
                    push() {
                        if (pid) {
                            const p = patient(cid, pid);
                            h.medicines([...p.medicines.values()].map(copy));
                            h.history([...p.history.values()].sort((a, b) => b.createdAt - a.createdAt).slice(0, 100).map(copy));
                            if (p.profile) h.profile(copy(p.profile));
                        }
                        const alerts = [...home(cid).alerts.values()].sort((a, b) => b.createdAt - a.createdAt);
                        if (opts.alerts === 'all') h.alerts(alerts.slice(0, 30).map(copy));
                        else if (pid) h.alerts(alerts.filter(a => a.patientId === pid).slice(0, 30).map(copy));
                        if (opts.patients) h.patients(profiles(cid));
                    }
                };
                subs.add(s);
                notify();
                return () => subs.delete(s);
            }
        })
    };
}

/** One phone: its own localStorage and window, running the real app scripts. */
function makePhone(now, role, setup = '') {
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
        globalThis.SMARTMED_ROLE = ${JSON.stringify(role)};
        globalThis.addEventListener = (...a) => __events.addEventListener(...a);
        globalThis.removeEventListener = (...a) => __events.removeEventListener(...a);
        globalThis.dispatchEvent = (e) => __events.dispatchEvent(e);
    `, Object.assign(ctx, { __events: events }));
    SCRIPTS.forEach(([file, src]) => vm.runInContext(src, ctx, { filename: file }));
    const run = code => vm.runInContext(code, ctx);
    run(setup);
    run('StorageManager.checkDateReset(); MedicineManager.init(); Care.ensureFields();');

    const storageEvents = [];
    events.addEventListener('storage', e => storageEvents.push(e.key));
    const json = (key, fallback) => JSON.parse(localStorage.getItem(key) || JSON.stringify(fallback));
    return {
        run,
        data,
        storageEvents,
        meds: () => json(run('StorageManager.KEYS.MEDICINES'), []),
        alerts: () => json('smartmed_notifications', []),
        history: () => json(run('StorageManager.KEYS.HISTORY'), []),
        profile: () => run('Auth.getProfile()'),
        /** What the pages do on a storage event: re-read medicines into memory. */
        refresh: () => run('Care.reload()'),
        findPatients: async (cloud, cid) => {
            ctx.__factory = cloud.factory;
            return run(`CloudSync.factory = __factory; CloudSync.findPatients(${JSON.stringify(cid)})`);
        },
        connect: async (cloud) => {
            ctx.__factory = cloud.factory;
            await run('CloudSync.init(__factory)');
            await settle();
            return run('CloudSync.status');
        }
    };
}

/** The caretaker's phone with one patient, Lakshmi, who has sugar. */
function caretakerPhone(now, extra = '') {
    return makePhone(now, 'caretaker', `
        Auth.createCaretaker({ name: 'Ravi', gender: 'male', conditions: ['bp'], pin: '9876', id: '${CID}' });
        Auth.addPatient({ patientName: 'Lakshmi Ammamma', age: 82, conditions: ['diabetes'],
                          vision: 'weak', hearing: 'weak', language: 'te', sampleMeds: true });
        ${extra}
    `);
}

function patientPhone(now, patientId) {
    return makePhone(now, 'patient', `Auth.saveLink({ caretakerId: '${CID}', patientId: '${patientId}', patientName: '' });`);
}

function morning(hh, mm) {
    return new Date(2026, 11, 2, hh, mm).getTime();
}

test('caretaker sets up, patient links with the Caretaker ID: same medicines and profile, PIN stays local', async () => {
    const now = { value: morning(7, 0) };
    const cloud = makeCloud();
    const caretaker = caretakerPhone(now);
    const pid = caretaker.run('Auth.activePatientId()');
    caretaker.run(`MedicineManager.markTaken('med-2')`); // a local change made before connecting

    assert.equal(await caretaker.connect(cloud), 'on');
    const home = cloud.caretakers.get(CID);
    assert.equal(home.doc.name, 'Ravi');
    assert.equal(home.doc.pin, undefined, 'PIN is never uploaded');
    assert.equal(cloud.patient(CID, pid).medicines.size, 8);

    // The patient's phone looks up the Caretaker ID and finds Lakshmi.
    const lookup = makePhone(now, 'patient');
    const patients = await lookup.findPatients(cloud, CID);
    assert.deepEqual(await lookup.findPatients(cloud, 'NOPE2345'), [], 'unknown ID finds nobody');
    assert.deepEqual(patients.map(p => p.patientName), ['Lakshmi Ammamma']);

    const patient = patientPhone(now, pid);
    assert.deepEqual(patient.meds(), [], 'a new patient phone starts empty');
    assert.equal(await patient.connect(cloud), 'on');
    patient.refresh();

    assert.deepEqual(
        patient.meds().map(m => [m.id, m.status]),
        caretaker.meds().map(m => [m.id, m.status]),
        'patient phone gets the caretaker\'s medicines'
    );
    assert.equal(patient.profile().patientName, 'Lakshmi Ammamma');
    assert.equal(patient.profile().language, 'te', 'patient screen language follows the caretaker');
    assert.equal(patient.profile().vision, 'weak');
    assert.equal(patient.run('Auth.getLink().patientName'), 'Lakshmi Ammamma', 'name shown on the login page');
    assert.equal(patient.run('Auth.getCaretaker()'), null, 'patient phone never holds the caretaker account');
});

test('patient takes a dose: caretaker gets the status, history and an alert naming the patient', async () => {
    const now = { value: morning(8, 5) };
    const cloud = makeCloud();
    const caretaker = caretakerPhone(now);
    const pid = caretaker.run('Auth.activePatientId()');
    await caretaker.connect(cloud);
    const patient = patientPhone(now, pid);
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
    assert.equal(alert.patientId, pid);
    assert.equal(alert.patientName, 'Lakshmi Ammamma');
    assert.ok(caretaker.storageEvents.includes('smartmed_notifications'), 'page is told to refresh');
});

test('caretaker edits the schedule: patient phone gets new and deleted medicines', async () => {
    const now = { value: morning(9, 0) };
    const cloud = makeCloud();
    const caretaker = caretakerPhone(now);
    const pid = caretaker.run('Auth.activePatientId()');
    await caretaker.connect(cloud);
    const patient = patientPhone(now, pid);
    await patient.connect(cloud);

    caretaker.run(`
        MedicineManager.add({ name: 'Thyronorm 50', rfid: 'thy', quantity: 10, session: 'Noon',
                              beforeFood: true, reminderTime: '13:00', slot: 9, dose: '2 tablets' });
        MedicineManager.delete('med-8');
    `);
    await settle();

    const meds = patient.meds();
    const thy = meds.find(m => m.name === 'Thyronorm 50');
    assert.ok(thy, 'new medicine arrived');
    assert.equal(thy.dose, '2 tablets');
    assert.equal(thy.purpose, 'thyroid', 'purpose guessed from the name');
    assert.ok(!meds.some(m => m.id === 'med-8'), 'deleted medicine is gone');
});

test('both phones detect the same missed doses: one alert per kind, one history entry per dose', async () => {
    const now = { value: morning(7, 0) };
    const cloud = makeCloud();
    const caretaker = caretakerPhone(now);
    const pid = caretaker.run('Auth.activePatientId()');
    await caretaker.connect(cloud);
    const patient = patientPhone(now, pid);
    await patient.connect(cloud);
    patient.refresh();

    now.value = morning(8, 45); // morning doses (08:00) are now 45 min late, grace is 30
    patient.run('Care.checkMissed()');
    caretaker.run('Care.checkMissed()');
    await settle();
    patient.refresh();
    caretaker.refresh();
    patient.run('Care.checkMissed()');
    caretaker.run('Care.checkMissed()');
    await settle();

    const alerts = [...cloud.caretakers.get(CID).alerts.values()].filter(a => /MISSED/.test(a.title));
    assert.deepEqual(alerts.map(a => a.title).sort(), ['🚨 IMPORTANT medicine MISSED', '🚨 Medicine MISSED']);
    assert.match(alerts.find(a => /IMPORTANT/.test(a.title)).message, /Metformin, Sugar/);
    const missedLogs = [...cloud.patient(CID, pid).history.values()].filter(h => h.status === 'Missed');
    assert.equal(missedLogs.length, 4, 'one log per morning medicine');
    assert.equal(caretaker.alerts().filter(a => /MISSED/.test(a.title)).length, 2);
    assert.equal(patient.alerts().filter(a => /MISSED/.test(a.title)).length, 2);
});

test('important medicines alert sooner than others', async () => {
    const now = { value: morning(7, 0) };
    const caretaker = caretakerPhone(now);
    now.value = morning(8, 20); // 20 min late: past half of 30 for sugar/BP, not for others
    const missed = caretaker.run('Care.checkMissed().map(m => m.name)');
    assert.deepEqual([...missed].sort(), ['Amlodipine', 'Metformin']);
});

test("next day: yesterday's statuses from the cloud reset to Pending", async () => {
    const now = { value: morning(21, 0) };
    const cloud = makeCloud();
    const caretaker = caretakerPhone(now);
    const pid = caretaker.run('Auth.activePatientId()');
    await caretaker.connect(cloud);
    caretaker.run(`MedicineManager.markTaken('med-6')`);
    await settle();

    now.value = new Date(2026, 11, 3, 7, 0).getTime();
    const patient = patientPhone(now, pid);
    await patient.connect(cloud);
    patient.refresh();

    assert.equal(patient.meds().find(m => m.id === 'med-6').status, 'Pending');
    await settle();
    assert.equal(cloud.patient(CID, pid).medicines.get('med-6').status, 'Pending', 'reset is pushed back up');
});

test('two patients: caretaker sees both, each patient phone only its own alerts', async () => {
    const now = { value: morning(8, 0) };
    const cloud = makeCloud();
    const caretaker = caretakerPhone(now, `Auth.addPatient({ patientName: 'Murugan Thatha', age: 88, hearing: 'deaf' });`);
    const [lakshmi, murugan] = caretaker.run('Auth.getCaretaker().patients.map(p => p.id)');
    caretaker.run(`Auth.switchPatient('${lakshmi}')`);
    await caretaker.connect(cloud);
    // Murugan's profile is uploaded when the caretaker shows him once.
    caretaker.run(`Auth.switchPatient('${murugan}')`);
    await caretaker.connect(cloud);

    const p1 = patientPhone(now, lakshmi);
    const p2 = patientPhone(now, murugan);
    await p1.connect(cloud);
    await p2.connect(cloud);
    p1.run(`Care.alertCaretaker('success', 'from lakshmi', 'x')`);
    p2.run(`Care.alertCaretaker('success', 'from murugan', 'y')`);
    await settle();

    const titles = caretaker.alerts().map(a => a.title);
    assert.ok(titles.includes('from lakshmi') && titles.includes('from murugan'));
    assert.ok(!p1.alerts().some(a => a.title === 'from murugan'), "Lakshmi's phone never gets Murugan's alerts");
    assert.equal(p2.profile().hearing, 'deaf');

    // The caretaker signs in on a new phone with the same Caretaker ID: both patients come down.
    const newPhone = makePhone(now, 'caretaker', `Auth.createCaretaker({ name: 'Ravi', pin: '1111', id: '${CID}' });`);
    await newPhone.connect(cloud);
    assert.deepEqual(
        [...newPhone.run('Auth.getCaretaker().patients.map(p => p.patientName)')].sort(),
        ['Lakshmi Ammamma', 'Murugan Thatha']
    );
});

test('old alerts pulled on first connect arrive already read', async () => {
    const now = { value: morning(8, 0) };
    const cloud = makeCloud();
    const first = caretakerPhone(now);
    const pid = first.run('Auth.activePatientId()');
    await first.connect(cloud);
    const patient = patientPhone(now, pid);
    await patient.connect(cloud);
    patient.run(`Care.alertCaretaker('success', 'old one', 'from an hour ago')`);
    await settle();

    now.value = morning(9, 0);
    const caretaker = makePhone(now, 'caretaker', `Auth.createCaretaker({ name: 'Ravi', pin: '1111', id: '${CID}' });`);
    await caretaker.connect(cloud);
    const old = caretaker.alerts().find(a => a.title === 'old one');
    assert.ok(old);
    assert.equal(old.read, true);
});

test('no Firebase keys: app stays local, lookups say "cannot check", nothing throws', async () => {
    const now = { value: morning(8, 0) };
    const phone = caretakerPhone(now);
    await phone.run('CloudSync.init(async () => null)');
    assert.equal(phone.run('CloudSync.status'), 'not-configured');
    assert.equal(await phone.run(`CloudSync.findPatients('ZZZZ9999')`), null);

    phone.run(`MedicineManager.markTaken('med-1')`); // hooks are no-ops when not connected
    assert.equal(phone.meds().find(m => m.id === 'med-1').status, 'Taken');

    const unlinked = makePhone(now, 'patient');
    await unlinked.run('CloudSync.init(async () => null)');
    assert.equal(unlinked.run('CloudSync.status'), 'off', 'a patient phone with no Caretaker ID stays off');
});

test('a patient added in the afternoon gets no MISSED alerts for that morning', () => {
    const now = { value: morning(15, 0) };
    const caretaker = caretakerPhone(now);
    assert.deepEqual([...caretaker.run('Care.checkMissed().map(m => m.name)')], []);
    now.value = new Date(2026, 11, 3, 9, 0).getTime(); // next morning: checks as normal
    caretaker.run('StorageManager.checkDateReset(); Care.reload();');
    assert.ok(caretaker.run('Care.checkMissed().length') > 0);
});

test('first upload fails: the phone keeps its medicines instead of taking the empty cloud list', async () => {
    const now = { value: morning(8, 0) };
    const cloud = makeCloud();
    const caretaker = caretakerPhone(now);
    const failing = async (ids) => ({ ...(await cloud.factory(ids)), putMedicine: () => Promise.reject(new Error('row-level security')) });
    assert.equal(await caretaker.connect({ factory: failing }), 'error');
    assert.equal(caretaker.meds().length, 8);
});

test('patient link: asked once, asked again only after 30 idle days', () => {
    const now = { value: morning(8, 0) };
    const phone = makePhone(now, 'patient');
    assert.equal(phone.run('Auth.linkNeeded()'), 'first');
    phone.run(`Auth.saveLink({ caretakerId: '${CID}', patientId: 'pabc', patientName: 'L' })`);
    assert.equal(phone.run('Auth.linkNeeded()'), null);
    now.value += 29 * 86400000;
    assert.equal(phone.run('Auth.linkNeeded()'), null);
    phone.run('Auth.touchLink()');
    now.value += 29 * 86400000;
    assert.equal(phone.run('Auth.linkNeeded()'), null, '30 days count from the last use');
    now.value += 2 * 86400000;
    assert.equal(phone.run('Auth.linkNeeded()'), 'expired');
});
