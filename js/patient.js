/**
 * Smart Medicine Management System - Patient (grandparent) screen
 *
 * Deliberately simple: one big instruction and one big button per screen.
 *   Home  ->  Step "please take 01"  ->  Scan NFC sleeve  ->  Correct / Wrong
 *         ->  Progress (✓ 01  ✓ 03  ○ 05  ○ 08)  ->  ... -> All done
 *
 * Everything is shown and spoken in the patient's language (js/i18n.js),
 * chosen by the caretaker. Alarms speak ("time for your medicine…") and
 * repeat until START is pressed, then ring again every `repeatMinutes`
 * until the dose is taken. With no voice for that language on the phone,
 * the alarm beeps instead. Every taken dose, wrong scan and missed dose is
 * sent to the caretaker feed (see js/care.js).
 */

(function () {
    const screenEl = document.getElementById('pScreen');
    const alarmEl = document.getElementById('pAlarm');
    const sheetEl = document.getElementById('pSheet');

    const state = {
        screen: 'home',
        flowSession: null,   // session locked in while the patient is going through steps
        beepTimer: null,
        nfcAbort: null
    };

    const hasNfc = 'NDEFReader' in window;

    // ───────────── helpers ─────────────

    const t = (key, vars) => I18N.t(key, vars);

    function esc(str) {
        return String(str ?? '').replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[c]));
    }

    function profile() {
        return Auth.getProfile();
    }

    function voiceOn() {
        return profile().voice !== false;
    }

    function speak(key, vars) {
        if (!voiceOn()) return;
        Voice.say(t(key, vars), I18N.info().speech);
    }

    function foodText(med) {
        return med.beforeFood ? t('beforeFood') : t('afterFood');
    }

    function sessionName(session) {
        return t('session_' + session);
    }

    function render(name, html) {
        state.screen = name;
        screenEl.innerHTML = html;
        window.scrollTo(0, 0);
    }

    function on(id, fn) {
        const el = document.getElementById(id);
        if (el) el.addEventListener('click', fn);
    }

    function activeSession() {
        return state.flowSession || Care.currentSession();
    }

    function greeting() {
        const hour = new Date().getHours();
        if (hour < 12) return t('greetMorning');
        if (hour < 17) return t('greetAfternoon');
        return t('greetEvening');
    }

    function nextSessionLine() {
        const next = Care.nextSession();
        return next ? esc(t('next', { time: Care.to12h(next.time) })) : '';
    }

    /** Fixed page text and the document language (fonts and screen readers need it). */
    function applyLanguage() {
        const lang = I18N.current();
        document.documentElement.lang = lang;
        document.getElementById('pAlarmTitle').textContent = t('alarmTitle');
        document.getElementById('pAlarmStart').textContent = t('start');
        document.getElementById('pSheetTitle').textContent = t('sheetTitle');
        document.getElementById('pSheetText').textContent = t('sheetText');
        document.getElementById('pSheetCancel').textContent = t('cancel');
        document.getElementById('pUnlockBtn').textContent = t('tapToStart');
    }

    // ───────────── screens ─────────────

    function homeScreen() {
        state.flowSession = null;
        Care.reload();
        const session = Care.currentSession();
        const meds = Care.sessionMeds(session);
        const remaining = meds.filter(m => m.status !== 'Taken');

        if (meds.length === 0) {
            render('home', `
                <h1 class="p-greet">${esc(greeting())}</h1>
                <div class="p-big-icon calm"><i class="fa-solid fa-mug-hot"></i></div>
                <p class="p-lead">${esc(t('noneNow'))}</p>
                <p class="p-foot">${nextSessionLine()}</p>
            `);
            return;
        }

        if (remaining.length === 0) {
            render('home', `
                <h1 class="p-greet">${esc(greeting())}</h1>
                <div class="p-big-icon ok"><i class="fa-solid fa-circle-check"></i></div>
                <p class="p-lead">${esc(t('allTaken', { session: sessionName(session) }))}</p>
                <p class="p-foot">${nextSessionLine()}</p>
            `);
            return;
        }

        const tiles = meds.map(m => `
            <div class="p-tile ${m.status === 'Taken' ? 'done' : ''}">
                ${m.status === 'Taken' ? '<i class="fa-solid fa-check"></i>' : esc(Care.slotLabel(m))}
            </div>`).join('');

        render('home', `
            <h1 class="p-greet">${esc(greeting())}</h1>
            <p class="p-lead">${esc(t('ready'))}</p>
            <section class="p-card">
                <h2 class="p-eyebrow">${esc(t('sessionMeds', { session: sessionName(session) }))}</h2>
                <div class="p-tiles">${tiles}</div>
                <p class="p-count">${esc(t('remaining', { n: remaining.length }))}</p>
            </section>
            <button class="big-btn" id="startBtn">${esc(t('start'))}</button>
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

    function stepScreen(med, quiet) {
        const meds = Care.sessionMeds(activeSession());
        const taken = meds.filter(m => m.status === 'Taken').length;
        const dose = I18N.dose(med);

        render('step', `
            <p class="p-eyebrow">${esc(t('step', { i: taken + 1, n: meds.length }))}</p>
            <h1 class="p-title">${esc(t('pleaseTake'))}</h1>
            <div class="p-slot">${esc(Care.slotLabel(med))}</div>
            <div class="p-med">
                <strong>${esc(med.name)}</strong>
                <span>${esc(dose)}</span>
                <span class="p-food">${esc(foodText(med))}</span>
            </div>
            <p class="p-hint"><i class="fa-solid fa-mobile-screen"></i> ${esc(t('scanHint'))}</p>
            <button class="big-btn" id="scanBtn">${esc(t('scan'))}</button>
            <button class="link-btn" id="backHome">${esc(t('back'))}</button>
        `);
        if (!quiet) speak('say_take', { n: Number(med.slot), dose, food: foodText(med) });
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
            <h1 class="p-title">${esc(t('holdNear'))}</h1>
            <p class="p-lead">${esc(t('medicineN', { slot: Care.slotLabel(expected) }))}</p>
            <button class="link-btn" id="cancelScan">${esc(t('cancel'))}</button>
        `);
        on('cancelScan', () => {
            if (state.nfcAbort) state.nfcAbort.abort();
            stepScreen(expected, true);
        });

        try {
            const reading = await readNfc();
            handleScan(expected, findScanned(reading));
        } catch (err) {
            if (err && err.name === 'AbortError') return;
            render('scanError', `
                <div class="p-big-icon warn"><i class="fa-solid fa-triangle-exclamation"></i></div>
                <h1 class="p-title">${esc(t('scanFailed'))}</h1>
                <p class="p-lead">${esc(t('allowNfc'))}</p>
                <button class="big-btn" id="retry">${esc(t('tryAgain'))}</button>
            `);
            on('retry', () => stepScreen(expected, true));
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

        Care.alertCaretaker(
            'warning',
            '⚠️ Wrong medicine scanned',
            `${p.patientName} scanned ${scanned ? Care.medText(scanned) : 'an unknown tag'} instead of ${Care.medText(expected)}.`
        );

        const scannedLine = scanned
            ? t('scannedMed', { slot: Care.slotLabel(scanned) })
            : t('scannedUnknown');

        render('wrong', `
            <div class="p-big-icon bad"><i class="fa-solid fa-circle-xmark"></i></div>
            <h1 class="p-title bad">${esc(t('wrongTitle'))}</h1>
            <p class="p-lead"><strong>${esc(t('dontTakeNow'))}</strong></p>
            <p class="p-lead">${esc(t('needMed', { slot: Care.slotLabel(expected) }))}</p>
            <p class="p-lead">${esc(scannedLine)}</p>
            <p class="p-hint">${esc(t('checkSleeve'))}</p>
            <button class="big-btn" id="tryAgain">${esc(t('tryAgain'))}</button>
        `);
        speak('say_wrong', { n: Number(expected.slot) });
        if (navigator.vibrate) navigator.vibrate([300, 150, 300]);
        on('tryAgain', () => stepScreen(expected, true));
    }

    function verifiedScreen(med) {
        const dose = I18N.dose(med);
        const count = I18N.tabletCount(med.dose);
        render('verified', `
            <div class="p-big-icon ok"><i class="fa-solid fa-circle-check"></i></div>
            <h1 class="p-title ok">${esc(t('verifiedTitle'))}</h1>
            <div class="p-slot small">${esc(Care.slotLabel(med))}</div>
            <div class="p-med">
                <strong>${esc(t('medicineN', { slot: Care.slotLabel(med) }))}</strong>
                <span>${esc(dose)}</span>
            </div>
            <p class="p-hint">${esc(t('takeNowConfirm'))}</p>
            <button class="big-btn" id="confirmBtn">${esc(t('confirm'))}</button>
        `);
        // "இப்பொழுது ஒரு மாத்திரை சாப்பிடுங்கள்" / "இப்போ 2 மாத்திரைகள் சாப்பிட வேண்டும்"
        speak('say_correct', { n: count === null ? undefined : count, dose });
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

        const left = Care.sessionMeds(activeSession()).filter(m => m.status !== 'Taken').length;
        if (left === 0) {
            doneScreen();
            return;
        }
        progressScreen();
        speak('say_taken');   // "நீங்கள் மாத்திரை சாப்பிட்டு விட்டீர்கள்"
    }

    function progressScreen() {
        Care.reload();
        const session = activeSession();
        const meds = Care.sessionMeds(session);
        const taken = meds.filter(m => m.status === 'Taken').length;

        const rows = meds.map(m => `
            <li class="${m.status === 'Taken' ? 'done' : ''}">
                <i class="fa-${m.status === 'Taken' ? 'solid fa-circle-check' : 'regular fa-circle'}"></i>
                ${esc(t('medicineN', { slot: Care.slotLabel(m) }))}
            </li>`).join('');

        render('progress', `
            <p class="p-banner ok"><i class="fa-solid fa-circle-check"></i> ${esc(t('takenTitle'))}</p>
            <p class="p-eyebrow">${esc(t('sessionMeds', { session: sessionName(session) }))}</p>
            <ul class="p-progress">${rows}</ul>
            <p class="p-count">${esc(t('completed', { a: taken, b: meds.length }))}</p>
            <button class="big-btn" id="continueBtn">${esc(t('continue'))}</button>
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
            <h1 class="p-title ok">${esc(t('wellDone'))}</h1>
            <p class="p-lead">${esc(t('allTaken', { session: sessionName(session) }))}</p>
            <p class="p-foot">${nextSessionLine()}</p>
            <button class="big-btn" id="homeBtn">${esc(t('ok'))}</button>
        `);
        speak('say_done');
        state.flowSession = null;
        on('homeBtn', homeScreen);
    }

    // ───────────── alarms ─────────────

    function playBeeps() {
        try {
            const Ctx = window.AudioContext || window.webkitAudioContext;
            if (!Ctx) return;
            const ctx = new Ctx();
            [0, 0.2, 0.55, 0.75].forEach(time => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.frequency.value = 880;
                gain.gain.setValueAtTime(0.25, ctx.currentTime + time);
                gain.gain.setValueAtTime(0, ctx.currentTime + time + 0.14);
                osc.start(ctx.currentTime + time);
                osc.stop(ctx.currentTime + time + 0.15);
            });
        } catch (e) { /* ignore */ }
    }

    function startBeeps() {
        if (state.beepTimer || alarmEl.hidden) return;
        playBeeps();
        state.beepTimer = setInterval(playBeeps, 3000);
    }

    function ringAlarm(session) {
        document.getElementById('pAlarmSession').textContent = t('sessionMeds', { session: sessionName(session) });
        alarmEl.hidden = false;

        // Voice instead of beeps; beeps only if this phone cannot speak the language.
        if (voiceOn()) {
            Voice.startLoop(t('say_alarm'), I18N.info().speech, 4000, startBeeps);
        } else {
            startBeeps();
        }
        if (navigator.vibrate) navigator.vibrate([600, 300, 600, 300, 600]);

        if ('Notification' in window && Notification.permission === 'granted') {
            try {
                new Notification(t('alarmTitle'), { body: t('say_alarm'), tag: 'smartmed-patient' });
            } catch (e) { /* ignore */ }
        }
    }

    function stopAlarm() {
        alarmEl.hidden = true;
        Voice.stopLoop();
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

    /**
     * Browsers only allow sound after the person has tapped the page once.
     * Ask for that one tap when the screen opens, so later alarms can speak.
     */
    function askForFirstTap() {
        const unlock = document.getElementById('pUnlock');
        const activated = navigator.userActivation ? navigator.userActivation.hasBeenActive : false;
        if (activated) return;
        unlock.hidden = false;
        document.getElementById('pUnlockBtn').addEventListener('click', () => {
            unlock.hidden = true;
            if (!alarmEl.hidden) {
                // An alarm was already up but could not make sound before this tap.
                if (state.beepTimer) { clearInterval(state.beepTimer); state.beepTimer = null; }
                ringAlarm(Care.currentSession());
            } else if (voiceOn()) {
                // Warm up speech inside the tap so the next alarm is allowed to talk.
                Voice.say(t('ready'), I18N.info().speech);
            }
        }, { once: true });
    }

    document.addEventListener('DOMContentLoaded', () => {
        StorageManager.checkDateReset();
        MedicineManager.init();
        Care.ensureFields();
        Voice.init();
        applyLanguage();

        updateClock();
        setInterval(updateClock, 15000);

        on('pAlarmStart', startFlow);
        on('pExit', () => {
            if (confirm(t('exitConfirm'))) Auth.logout('patient');
        });

        window.addEventListener('storage', (e) => {
            // Caretaker changed medicines (other tab or the other phone) → refresh the home screen.
            if (e.key === StorageManager.KEYS.MEDICINES && state.screen === 'home') homeScreen();
            // Caretaker changed the language.
            if (e.key === Auth.PROFILE_KEY) {
                applyLanguage();
                if (state.screen === 'home') homeScreen();
            }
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

        askForFirstTap();
        homeScreen();
        tick();
        setInterval(tick, 15000);
        CloudSync.init();
    });
})();
