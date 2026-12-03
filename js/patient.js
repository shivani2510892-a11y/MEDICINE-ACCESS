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
 *
 * Age, eyesight and hearing (set by the caretaker) adapt the screen, see
 * Health.screenNeeds: bigger text, high contrast, slower speech, a flashing
 * colour alarm for weak hearing, and for blind patients a "touch any sleeve"
 * mode where the phone says yes / no for each sleeve held against it.
 */

(function () {
    const screenEl = document.getElementById('pScreen');
    const alarmEl = document.getElementById('pAlarm');
    const sheetEl = document.getElementById('pSheet');

    const state = {
        screen: 'home',
        flowSession: null,   // session locked in while the patient is going through steps
        beepTimer: null,
        nfcAbort: null,
        touchPending: null   // blind mode: the medicine the phone just said "yes" to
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

    function needs() {
        return Health.screenNeeds(profile());
    }

    /** Blind patients always get voice: it is how the app talks to them. */
    function voiceOn() {
        return needs().touchMode || (profile().voice !== false && needs().voice);
    }

    function purposeName(med) {
        return t('purpose_' + (med.purpose || 'other'));
    }

    function importantBadge(med) {
        if (!Health.isEssential(med)) return '';
        return `<span class="p-important"><i class="fa-solid fa-star"></i> ${esc(t('important'))} · ${esc(purposeName(med))}</span>`;
    }

    function vibrate(pattern) {
        if (navigator.vibrate) navigator.vibrate(pattern);
    }

    /** Bigger text, contrast and speech speed for this patient. */
    function applyNeeds() {
        const n = needs();
        document.documentElement.style.fontSize = `${Math.round(20 * n.textScale)}px`;
        document.body.classList.toggle('vision-weak', n.highContrast);
        document.body.classList.toggle('vision-blind', n.touchMode);
        document.body.classList.toggle('hearing-flash', n.flash);
        Voice.rate = n.speechRate;
    }

    function scoped(base) {
        return Auth.scopedKey(`${base}_${new Date().toDateString()}`);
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
            <div class="p-tile ${m.status === 'Taken' ? 'done' : ''} ${Health.isEssential(m) ? 'important' : ''}">
                ${m.status === 'Taken' ? '<i class="fa-solid fa-check"></i>' : esc(Care.slotLabel(m))}
                ${Health.isEssential(m) && m.status !== 'Taken' ? `<small>${esc(purposeName(m))}</small>` : ''}
            </div>`).join('');

        // Blind patients: the whole screen is one button.
        if (needs().touchMode) {
            render('home', `
                <button class="p-touch-area" id="startBtn">
                    <span class="p-greet">${esc(greeting())}</span>
                    <span class="p-lead">${esc(t('remaining', { n: remaining.length }))}</span>
                    <span class="p-touch-go">${esc(t('start'))}</span>
                </button>
            `);
            on('startBtn', startFlow);
            return;
        }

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
        if (needs().touchMode) touchFlow();
        else nextStep();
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
            ${importantBadge(med)}
            <div class="p-slot ${Health.isEssential(med) ? 'important' : ''}">${esc(Care.slotLabel(med))}</div>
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
            openSheet(Care.sessionMeds(activeSession()), m => handleScan(expected, m));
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

    /** Stand-in for an NFC tap where the browser cannot read NFC (desktop demo). */
    function openSheet(meds, onPick) {
        const grid = document.getElementById('pSheetGrid');
        grid.innerHTML = '';
        meds.forEach(m => {
            const b = document.createElement('button');
            b.className = 'p-tile';
            b.textContent = Care.slotLabel(m);
            b.addEventListener('click', (e) => {
                e.stopPropagation();
                sheetEl.hidden = true;
                onPick(m);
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
        vibrate([300, 150, 300]);
        on('tryAgain', () => stepScreen(expected, true));
    }

    function verifiedScreen(med) {
        const dose = I18N.dose(med);
        const count = I18N.tabletCount(med.dose);
        render('verified', `
            <div class="p-big-icon ok"><i class="fa-solid fa-circle-check"></i></div>
            <h1 class="p-title ok">${esc(t('verifiedTitle'))}</h1>
            ${importantBadge(med)}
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

    function recordTaken(med) {
        Care.reload();
        const p = profile();
        const wasLate = med.status === 'Missed';
        MedicineManager.markTaken(med.id);
        Auth.touchLink();
        Care.alertCaretaker(
            'success',
            wasLate ? '✅ Medicine taken (late)' : '✅ Medicine taken',
            `${p.patientName} took ${Care.medText(med)} at ${Care.nowTime12()}.`
        );
    }

    function confirmTaken(med) {
        recordTaken(med);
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
        const key = scoped(`smartmed_done_${session}`);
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
        state.touchPending = null;
        stopNfc();
        on('homeBtn', homeScreen);
    }

    // ───────────── blind mode: touch any sleeve ─────────────
    //
    // A blind patient cannot read sleeve numbers, so the order does not matter:
    // they pick up any sleeve and hold it to the phone. The phone answers out
    // loud (and with a vibration pattern):
    //   yes    -> "this is your sugar medicine, take 1 tablet, then tap the screen"
    //   no     -> "don't take this one now, put it back"
    //   taken  -> "you already took this one"
    // Tapping anywhere confirms the dose.

    function touchScreen(kind, text) {
        const icon = { ready: 'fa-hand-holding-medical', yes: 'fa-circle-check', no: 'fa-circle-xmark', taken: 'fa-circle-check' }[kind];
        render('touch', `
            <button class="p-touch-area ${kind}" id="touchArea" aria-live="assertive">
                <span class="p-big-icon"><i class="fa-solid ${icon}"></i></span>
                <span class="p-title">${esc(text)}</span>
                <span class="p-hint">${esc(kind === 'yes' ? t('tapAnywhere') : t('touchHelp'))}</span>
            </button>
        `);
        on('touchArea', onTouchTap);
    }

    function touchFlow() {
        state.touchPending = null;
        const left = Care.sessionMeds(activeSession()).filter(m => m.status !== 'Taken');
        if (!left.length) {
            doneScreen();
            return;
        }
        touchScreen('ready', t('touchTitle'));
        speak('say_touch_start');
        listenForSleeves();
    }

    function onTouchTap() {
        const med = state.touchPending;
        if (!med) {
            // Nothing to confirm yet: repeat the instruction, or offer the demo picker.
            speak('say_touch_start');
            if (!hasNfc) openSheet(MedicineManager.getAll(), onSleeve);
            return;
        }
        state.touchPending = null;
        recordTaken(med);
        vibrate([80, 60, 80, 60, 400]);
        const left = Care.sessionMeds(activeSession()).filter(m => m.status !== 'Taken').length;
        if (!left) {
            doneScreen();
            return;
        }
        touchScreen('ready', t('touchTitle'));
        speak('say_touch_left', { n: left });
    }

    function onSleeve(med) {
        Care.reload();
        const fresh = med && MedicineManager.getAll().find(m => m.id === med.id);
        const due = fresh && fresh.session === activeSession();
        if (!fresh) {
            state.touchPending = null;
            touchScreen('no', t('scannedUnknown'));
            speak('say_touch_unknown');
            vibrate([120, 80, 120, 80, 120]);
        } else if (due && fresh.status === 'Taken') {
            state.touchPending = null;
            touchScreen('taken', t('takenTitle'));
            speak('say_touch_taken');
            vibrate([120, 80, 120]);
        } else if (due) {
            state.touchPending = fresh;
            const dose = I18N.dose(fresh);
            touchScreen('yes', `${t('verifiedTitle')} · ${dose}`);
            speak('say_touch_yes', { purpose: purposeName(fresh), dose });
            vibrate([600]);
        } else {
            state.touchPending = null;
            touchScreen('no', t('dontTakeNow'));
            speak('say_touch_no');
            vibrate([120, 80, 120, 80, 120]);
        }
    }

    /** Keep NFC listening for the whole blind-mode session, one sleeve after another. */
    async function listenForSleeves() {
        if (!hasNfc) return;
        stopNfc();
        try {
            const reader = new NDEFReader();
            state.nfcAbort = new AbortController();
            await reader.scan({ signal: state.nfcAbort.signal });
            reader.onreading = (event) => {
                let text = null;
                for (const record of event.message.records || []) {
                    if (record.recordType === 'text') text = new TextDecoder(record.encoding || 'utf-8').decode(record.data);
                }
                onSleeve(findScanned({ serial: event.serialNumber || '', text }));
            };
        } catch (err) {
            if (err && err.name !== 'AbortError') speak('allowNfc');
        }
    }

    function stopNfc() {
        if (state.nfcAbort) {
            try { state.nfcAbort.abort(); } catch (e) { /* ignore */ }
        }
        state.nfcAbort = null;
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
        // Weak hearing: the whole screen flashes colours (see .p-alarm.flash) and vibrates longer.
        alarmEl.classList.toggle('flash', needs().flash);
        vibrate(needs().flash ? [1000, 300, 1000, 300, 1000, 300, 1000] : [600, 300, 600, 300, 600]);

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
            const key = scoped(`smartmed_last_ring_${session}`);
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
        applyNeeds();
        applyLanguage();
        Auth.touchLink();

        updateClock();
        setInterval(updateClock, 15000);

        on('pAlarmStart', startFlow);
        // Blind patients: a tap anywhere on the alarm starts.
        alarmEl.addEventListener('click', (e) => {
            if (needs().touchMode && !e.target.closest('#pAlarmStart')) startFlow();
        });
        on('pExit', () => {
            if (confirm(t('exitConfirm'))) Auth.logout('patient');
        });

        window.addEventListener('storage', (e) => {
            // Caretaker changed medicines (other tab or the other phone) → refresh the home screen.
            if (e.key === StorageManager.KEYS.MEDICINES && state.screen === 'home') homeScreen();
            // Caretaker changed the language.
            if (e.key === Auth.PROFILE_KEY) {
                applyNeeds();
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
