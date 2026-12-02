/**
 * Smart Medicine Management System - Patient (grandparent) screen
 *
 * Deliberately simple: one big instruction and one big button per screen.
 *   Home  ->  Step "please take 01"  ->  Scan NFC sleeve  ->  Verified / Wrong
 *         ->  Progress (✓ 01  ✓ 03  ○ 05  ○ 08)  ->  ... -> All done
 *
 * Alarms ring at each medicine's reminder time and repeat every
 * `repeatMinutes` until the dose is taken. Every taken dose, wrong scan
 * and missed dose is sent to the caretaker feed (see js/care.js).
 */

(function () {
    const screenEl = document.getElementById('pScreen');
    const alarmEl = document.getElementById('pAlarm');
    const sheetEl = document.getElementById('pSheet');
    const audioEl = document.getElementById('reminderAudio');

    const state = {
        screen: 'home',
        flowSession: null,   // session locked in while the patient is going through steps
        beepTimer: null,
        nfcAbort: null
    };

    const hasNfc = 'NDEFReader' in window;

    // ───────────── helpers ─────────────

    function esc(str) {
        return String(str ?? '').replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[c]));
    }

    function profile() {
        return Auth.getProfile();
    }

    function speak(text) {
        if (!profile().voice || !('speechSynthesis' in window)) return;
        try {
            window.speechSynthesis.cancel();
            const u = new SpeechSynthesisUtterance(text);
            u.rate = 0.85;
            window.speechSynthesis.speak(u);
        } catch (e) { /* ignore */ }
    }

    function spokenNumber(med) {
        return `number ${Number(med.slot)}`;
    }

    function foodText(med) {
        return med.beforeFood ? 'Before food' : 'After food';
    }

    function render(name, html) {
        state.screen = name;
        screenEl.innerHTML = html;
        screenEl.scrollTop = 0;
        window.scrollTo(0, 0);
    }

    function on(id, fn) {
        const el = document.getElementById(id);
        if (el) el.addEventListener('click', fn);
    }

    function activeSession() {
        return state.flowSession || Care.currentSession();
    }

    function nextSessionLine() {
        const next = Care.nextSession();
        return next ? `Next session: ${Care.to12h(next.time)}` : '';
    }

    // ───────────── screens ─────────────

    function homeScreen() {
        state.flowSession = null;
        Care.reload();
        const session = Care.currentSession();
        const meds = Care.sessionMeds(session);
        const remaining = meds.filter(m => m.status !== 'Taken');
        const label = Care.SESSION_LABEL[session];

        if (meds.length === 0) {
            render('home', `
                <h1 class="p-greet">${Care.greeting()}</h1>
                <div class="p-big-icon calm"><i class="fa-solid fa-mug-hot"></i></div>
                <p class="p-lead">No medicines right now.</p>
                <p class="p-foot">${nextSessionLine()}</p>
            `);
            return;
        }

        if (remaining.length === 0) {
            render('home', `
                <h1 class="p-greet">${Care.greeting()}</h1>
                <div class="p-big-icon ok"><i class="fa-solid fa-circle-check"></i></div>
                <p class="p-lead">All ${label.toLowerCase()} medicines are taken.</p>
                <p class="p-foot">${nextSessionLine()}</p>
            `);
            return;
        }

        const tiles = meds.map(m => `
            <div class="p-tile ${m.status === 'Taken' ? 'done' : ''}">
                ${m.status === 'Taken' ? '<i class="fa-solid fa-check"></i>' : esc(Care.slotLabel(m))}
            </div>`).join('');

        render('home', `
            <h1 class="p-greet">${Care.greeting()}</h1>
            <p class="p-lead">Your medicines are ready.</p>
            <section class="p-card">
                <h2 class="p-eyebrow">TODAY'S ${label} SESSION</h2>
                <div class="p-tiles">${tiles}</div>
                <p class="p-count">${remaining.length} medicine${remaining.length === 1 ? '' : 's'} remaining</p>
            </section>
            <button class="big-btn" id="startBtn">START</button>
            <p class="p-foot">${nextSessionLine()}</p>
        `);
        on('startBtn', startFlow);
    }

    function startFlow() {
        stopAlarm();
        state.flowSession = Care.currentSession();
        nextStep();
    }

    function nextStep() {
        Care.reload();
        const meds = Care.sessionMeds(activeSession());
        const remaining = meds.filter(m => m.status !== 'Taken');
        if (remaining.length === 0) {
            doneScreen();
            return;
        }
        stepScreen(remaining[0]);
    }

    function stepScreen(med) {
        const meds = Care.sessionMeds(activeSession());
        const taken = meds.filter(m => m.status === 'Taken').length;

        render('step', `
            <p class="p-eyebrow">STEP ${taken + 1} OF ${meds.length}</p>
            <h1 class="p-title">PLEASE TAKE MEDICINE</h1>
            <div class="p-slot">${esc(Care.slotLabel(med))}</div>
            <div class="p-med">
                <strong>${esc(med.name)}</strong>
                <span>${esc(med.dose)}</span>
                <span class="p-food">${foodText(med)}</span>
            </div>
            <p class="p-hint"><i class="fa-solid fa-mobile-screen"></i> Scan the NFC tag on the sleeve.</p>
            <button class="big-btn" id="scanBtn">SCAN MEDICINE</button>
            <button class="link-btn" id="backHome">Back</button>
        `);
        speak(`Please take medicine ${spokenNumber(med)}. ${med.dose}. ${foodText(med)}. Then scan the sleeve.`);
        on('scanBtn', () => scan(med));
        on('backHome', homeScreen);
    }

    // ───────────── scanning ─────────────

    async function scan(expected) {
        if (!hasNfc) {
            openSheet(expected);
            return;
        }

        render('scanning', `
            <div class="p-big-icon pulse"><i class="fa-solid fa-wifi fa-rotate-90"></i></div>
            <h1 class="p-title">HOLD PHONE NEAR THE SLEEVE</h1>
            <p class="p-lead">Medicine ${esc(Care.slotLabel(expected))}</p>
            <button class="link-btn" id="cancelScan">Cancel</button>
        `);
        on('cancelScan', () => {
            if (state.nfcAbort) state.nfcAbort.abort();
            stepScreen(expected);
        });

        try {
            const reading = await readNfc();
            handleScan(expected, findScanned(reading));
        } catch (err) {
            if (err && err.name === 'AbortError') return;
            render('scanError', `
                <div class="p-big-icon warn"><i class="fa-solid fa-triangle-exclamation"></i></div>
                <h1 class="p-title">COULD NOT SCAN</h1>
                <p class="p-lead">Please allow NFC and try again.</p>
                <button class="big-btn" id="retry">TRY AGAIN</button>
            `);
            on('retry', () => stepScreen(expected));
        }
    }

    async function readNfc() {
        const reader = new NDEFReader();
        state.nfcAbort = new AbortController();
        await reader.scan({ signal: state.nfcAbort.signal });
        return new Promise((resolve, reject) => {
            reader.onreading = (event) => {
                let text = null;
                for (const record of event.message.records || []) {
                    if (record.recordType === 'text') {
                        text = new TextDecoder(record.encoding || 'utf-8').decode(record.data);
                    }
                }
                state.nfcAbort.abort();
                resolve({ serial: event.serialNumber || '', text });
            };
            reader.onreadingerror = () => reject(new Error('NFC read error'));
        });
    }

    /** Match a tag by its serial number (stored as the medicine's tag ID) or by a text record with the slot number. */
    function findScanned({ serial, text }) {
        const sessionMeds = Care.sessionMeds(activeSession());
        const all = MedicineManager.getAll();
        const s = (serial || '').toLowerCase();
        const bySerial = m => s && (m.rfid || '').toLowerCase() === s;
        const byText = m => text && (Number(text.trim()) === Number(m.slot) ||
            text.trim().toLowerCase() === m.name.toLowerCase());
        return sessionMeds.find(bySerial) || sessionMeds.find(byText) ||
            all.find(bySerial) || all.find(byText) || null;
    }

    function openSheet(expected) {
        const grid = document.getElementById('pSheetGrid');
        grid.innerHTML = '';
        Care.sessionMeds(activeSession()).forEach(m => {
            const b = document.createElement('button');
            b.className = 'p-tile';
            b.textContent = Care.slotLabel(m);
            b.addEventListener('click', () => {
                sheetEl.hidden = true;
                handleScan(expected, m);
            });
            grid.appendChild(b);
        });
        document.getElementById('pSheetCancel').onclick = () => { sheetEl.hidden = true; };
        sheetEl.hidden = false;
    }

    function sameMedicine(a, b) {
        if (!a || !b) return false;
        if (a.id === b.id) return true;
        return (a.rfid && b.rfid && a.rfid.toLowerCase() === b.rfid.toLowerCase());
    }

    function handleScan(expected, scanned) {
        const p = profile();
        if (sameMedicine(expected, scanned)) {
            verifiedScreen(expected);
            return;
        }

        const scannedText = scanned ? `medicine ${Care.slotLabel(scanned)}` : 'a tag that is not registered';
        Care.alertCaretaker(
            'warning',
            '⚠️ Wrong medicine scanned',
            `${p.patientName} scanned ${scanned ? Care.medText(scanned) : 'an unknown tag'} instead of ${Care.medText(expected)}.`
        );

        render('wrong', `
            <div class="p-big-icon bad"><i class="fa-solid fa-circle-xmark"></i></div>
            <h1 class="p-title bad">WRONG MEDICINE!</h1>
            <p class="p-lead">You need medicine <strong>${esc(Care.slotLabel(expected))}</strong>.</p>
            <p class="p-lead">You scanned ${esc(scannedText)}.</p>
            <p class="p-hint">Please check the medicine sleeve.</p>
            <button class="big-btn" id="tryAgain">TRY AGAIN</button>
        `);
        speak(`Wrong medicine. You need medicine ${spokenNumber(expected)}. Please check the sleeve.`);
        if (navigator.vibrate) navigator.vibrate([300, 150, 300]);
        on('tryAgain', () => stepScreen(expected));
    }

    function verifiedScreen(med) {
        render('verified', `
            <div class="p-big-icon ok"><i class="fa-solid fa-circle-check"></i></div>
            <h1 class="p-title ok">MEDICINE VERIFIED!</h1>
            <div class="p-slot small">${esc(Care.slotLabel(med))}</div>
            <div class="p-med">
                <strong>Medicine ${esc(Care.slotLabel(med))}</strong>
                <span>${esc(med.dose)}</span>
            </div>
            <p class="p-hint">Take it now, then press confirm.</p>
            <button class="big-btn" id="confirmBtn">CONFIRM</button>
        `);
        speak(`Correct. Take ${med.dose} now, then press confirm.`);
        on('confirmBtn', () => confirmTaken(med));
    }

    function confirmTaken(med) {
        Care.reload();
        const p = profile();
        const wasLate = med.status === 'Missed';
        MedicineManager.markTaken(med.id);
        Care.alertCaretaker(
            'success',
            wasLate ? '✅ Medicine taken (late)' : '✅ Medicine taken',
            `${p.patientName} took ${Care.medText(med)} at ${Care.nowTime12()}.`
        );
        progressScreen();
    }

    function progressScreen() {
        Care.reload();
        const session = activeSession();
        const meds = Care.sessionMeds(session);
        const taken = meds.filter(m => m.status === 'Taken').length;

        const rows = meds.map(m => `
            <li class="${m.status === 'Taken' ? 'done' : ''}">
                <i class="fa-${m.status === 'Taken' ? 'solid fa-circle-check' : 'regular fa-circle'}"></i>
                Medicine ${esc(Care.slotLabel(m))}
            </li>`).join('');

        render('progress', `
            <p class="p-eyebrow">${Care.SESSION_LABEL[session]} SESSION</p>
            <ul class="p-progress">${rows}</ul>
            <p class="p-count">${taken} OF ${meds.length} COMPLETED</p>
            <button class="big-btn" id="continueBtn">CONTINUE</button>
        `);
        on('continueBtn', nextStep);
    }

    function doneScreen() {
        const session = activeSession();
        const p = profile();
        const key = `smartmed_done_${new Date().toDateString()}_${session}`;
        try {
            if (!localStorage.getItem(key)) {
                localStorage.setItem(key, '1');
                Care.alertCaretaker(
                    'success',
                    `🎉 ${session} session complete`,
                    `${p.patientName} has taken all ${session.toLowerCase()} medicines.`
                );
            }
        } catch (e) { /* ignore */ }

        render('done', `
            <div class="p-big-icon ok"><i class="fa-solid fa-face-smile"></i></div>
            <h1 class="p-title ok">WELL DONE!</h1>
            <p class="p-lead">All ${Care.SESSION_LABEL[session].toLowerCase()} medicines are taken.</p>
            <p class="p-foot">${nextSessionLine()}</p>
            <button class="big-btn" id="homeBtn">OK</button>
        `);
        speak('Well done. All medicines are taken.');
        state.flowSession = null;
        on('homeBtn', homeScreen);
    }

    // ───────────── alarms ─────────────

    function playBeeps() {
        try {
            const Ctx = window.AudioContext || window.webkitAudioContext;
            if (!Ctx) return;
            const ctx = new Ctx();
            [0, 0.2, 0.55, 0.75].forEach(t => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.frequency.value = 880;
                gain.gain.setValueAtTime(0.25, ctx.currentTime + t);
                gain.gain.setValueAtTime(0, ctx.currentTime + t + 0.14);
                osc.start(ctx.currentTime + t);
                osc.stop(ctx.currentTime + t + 0.15);
            });
        } catch (e) { /* ignore */ }
    }

    function ringAlarm(session) {
        document.getElementById('pAlarmSession').textContent =
            `${Care.SESSION_LABEL[session].charAt(0)}${Care.SESSION_LABEL[session].slice(1).toLowerCase()} session`;
        alarmEl.hidden = false;

        if (audioEl) {
            audioEl.loop = true;
            audioEl.currentTime = 0;
            audioEl.play().catch(() => {
                playBeeps();
                state.beepTimer = setInterval(playBeeps, 3000);
            });
        }
        if (navigator.vibrate) navigator.vibrate([600, 300, 600, 300, 600]);
        speak('Time for your medicine. Press start.');

        if ('Notification' in window && Notification.permission === 'granted') {
            try {
                new Notification('Time for your medicine', { body: 'Open SmartMed and press START.', tag: 'smartmed-patient' });
            } catch (e) { /* ignore */ }
        }
    }

    function stopAlarm() {
        alarmEl.hidden = true;
        if (audioEl) { audioEl.pause(); audioEl.loop = false; }
        if (state.beepTimer) { clearInterval(state.beepTimer); state.beepTimer = null; }
    }

    /** Runs every 15 s: missed-dose check, alarms, and keeps the home screen fresh. */
    function tick() {
        Care.checkMissed();

        const session = Care.currentSession();
        const due = Care.sessionMeds(session)
            .filter(m => m.status !== 'Taken' && Care.minutesSinceDue(m) >= 0);

        const inFlow = !!state.flowSession;
        if (due.length && !inFlow && alarmEl.hidden) {
            const key = `smartmed_last_ring_${new Date().toDateString()}_${session}`;
            const repeatMs = (Number(profile().repeatMinutes) || 5) * 60000;
            let last = 0;
            try { last = Number(localStorage.getItem(key)) || 0; } catch (e) { }

            if (Date.now() - last >= repeatMs) {
                try { localStorage.setItem(key, String(Date.now())); } catch (e) { }
                if (!last) {
                    Care.alertCaretaker(
                        'reminder',
                        `⏰ ${session} reminder ringing`,
                        `${profile().patientName} has been reminded to take ${due.length} medicine${due.length === 1 ? '' : 's'}.`
                    );
                }
                ringAlarm(session);
            }
        }

        if (state.screen === 'home') homeScreen();
    }

    // ───────────── boot ─────────────

    function updateClock() {
        document.getElementById('pClock').textContent =
            new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true });
    }

    document.addEventListener('DOMContentLoaded', () => {
        StorageManager.checkDateReset();
        MedicineManager.init();
        Care.ensureFields();

        updateClock();
        setInterval(updateClock, 15000);

        on('pAlarmStart', startFlow);
        on('pExit', () => {
            if (confirm('Switch user? You will go back to the login screen.')) Auth.logout('patient');
        });

        // Caretaker changed medicines in another tab → refresh the home screen.
        window.addEventListener('storage', (e) => {
            if (e.key === StorageManager.KEYS.MEDICINES && state.screen === 'home') homeScreen();
        });

        if ('Notification' in window && Notification.permission === 'default') {
            Notification.requestPermission().catch(() => { });
        }

        // Show a small cloud icon while linked to the caretaker's phone.
        window.addEventListener('sync-status', (e) => {
            const icon = document.getElementById('pSync');
            icon.hidden = e.detail.status === 'off';
            icon.className = 'p-sync ' + e.detail.status;
            icon.title = e.detail.status === 'on' ? 'Connected to caretaker' : (e.detail.detail || e.detail.status);
        });

        homeScreen();
        tick();
        setInterval(tick, 15000);
        CloudSync.init();
    });
})();
