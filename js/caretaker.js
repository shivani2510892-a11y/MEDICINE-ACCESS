/**
 * Smart Medicine Management System - Caretaker live layer
 * Loaded after app.js on caretaker.html.
 *  - live toasts + browser notifications when a patient takes, misses, or
 *    scans the wrong medicine (another tab via 'storage', this tab via 'care-alert')
 *  - runs the missed-dose check so alerts fire even if the patient screen is closed
 *  - my patients: add (age, eyesight, hearing, health issues…), edit, switch
 *  - my account: Caretaker ID, name, gender, health issues, PIN
 *  - connect card: setup link for the active patient's phone
 */

(function () {
    const seen = new Set();
    const $ = id => document.getElementById(id);
    let editingId = null;   // patient being edited in the modal, null = adding

    function esc(str) {
        return String(str ?? '').replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[c]));
    }

    function refresh() {
        Care.reload();
        NotificationManager.loadNotifications();
        Dashboard.renderAll();
    }

    // ───────────── alerts ─────────────

    function toast(alert) {
        const stack = $('toastStack');
        if (!stack) return;
        const el = document.createElement('div');
        el.className = `toast ${alert.type}`;
        const who = alert.patientName && !String(alert.message).includes(alert.patientName)
            ? `<em>${esc(alert.patientName)}</em> · ` : '';
        el.innerHTML = `<strong>${esc(alert.title)}</strong><p>${who}${esc(alert.message)}</p><small>${esc(alert.time)}</small>`;
        el.addEventListener('click', () => el.remove());
        stack.prepend(el);
        setTimeout(() => el.remove(), alert.type === 'warning' ? 20000 : 8000);
    }

    function announce(alert) {
        if (seen.has(alert.id)) return;
        seen.add(alert.id);
        // Older alerts pulled from the cloud on first connect go in the feed, not in pop-ups.
        if (alert.createdAt && Date.now() - alert.createdAt > CloudSync.RECENT_MS) return;
        toast(alert);

        const settings = StorageManager.getSettings();
        if (settings.notifications && 'Notification' in window && Notification.permission === 'granted') {
            try {
                new Notification(alert.title, { body: alert.message, tag: alert.id });
            } catch (e) { /* ignore */ }
        }
        if (settings.sound && alert.type === 'warning') {
            NotificationManager.playSynthBeeps();
        }
    }

    // ───────────── shared form bits ─────────────

    function conditionChips(fieldset, selected) {
        fieldset.querySelectorAll('label').forEach(l => l.remove());
        Health.CONDITIONS.forEach(c => {
            const label = document.createElement('label');
            label.className = 'pt-chip';
            label.innerHTML = `<input type="checkbox" value="${c.key}" ${selected.includes(c.key) ? 'checked' : ''}>
                <i class="fa-solid ${c.icon}"></i> ${esc(c.label)}`;
            fieldset.appendChild(label);
        });
    }

    function checkedConditions(fieldset) {
        return [...fieldset.querySelectorAll('input:checked')].map(i => i.value);
    }

    function setupLanguagePicker() {
        Voice.init();
        const select = $('pfLanguage');
        const note = $('pfVoiceNote');
        select.innerHTML = I18N.languages
            .map(l => `<option value="${l.code}">${esc(l.native)}${l.native !== l.name ? ` (${l.name})` : ''}</option>`)
            .join('');

        $('pfHear').addEventListener('click', async () => {
            const lang = select.value;
            const info = I18N.info(lang);
            const spoke = await Voice.say(I18N.t('say_sample', {}, lang), info.speech);
            note.hidden = spoke;
            if (!spoke) {
                note.textContent = `This phone has no ${info.name} voice. On the patient's Android phone: Settings → ` +
                    `search "Text-to-speech" → Google → Install voice data → ${info.name}. ` +
                    `Without it, the patient's alarm beeps instead of speaking.`;
            }
        });
        select.addEventListener('change', () => { note.hidden = true; });
    }

    // ───────────── my patients ─────────────

    const VISION = { good: 'Sees well', weak: 'Weak eyesight', blind: 'Cannot see' };
    const HEARING = { good: 'Hears well', weak: 'Hard of hearing', deaf: 'Cannot hear' };

    /** Plain-words summary of how the patient's screen will behave. */
    function needsText(p) {
        const n = Health.screenNeeds(p);
        const parts = [];
        if (n.touchMode) parts.push('touch-a-sleeve mode with spoken yes/no');
        if (n.highContrast) parts.push('high-contrast screen');
        if (n.textScale > 1) parts.push(`text ${Math.round(n.textScale * 100)}%`);
        if (n.speechRate < 0.85) parts.push('slower voice');
        if (n.flash) parts.push('red/green/blue flashing alarm + strong vibration');
        if (!n.voice) parts.push('no voice (cannot hear)');
        return parts.length ? `Patient screen: ${parts.join(', ')}.` : 'Patient screen: standard large layout.';
    }

    function renderPatients() {
        const account = Auth.getCaretaker();
        const activeId = account.activePatientId;
        const list = $('patientList');

        if (!account.patients.length) {
            list.innerHTML = `<p class="pt-empty">No patients yet. Tap <strong>Add patient</strong> to set up the first one.</p>`;
        } else {
            list.innerHTML = account.patients.map(s => {
                const p = Auth.getProfile(s.id);
                const conds = (p.conditions || []).map(k => `<span class="pt-cond">${esc(Health.info(k).label)}</span>`).join('');
                return `
                <article class="pt-card ${s.id === activeId ? 'active' : ''}">
                    <header>
                        <strong>${esc(p.patientName)}</strong>
                        ${s.id === activeId ? '<span class="pt-active">Showing</span>' : ''}
                    </header>
                    <p>${p.age ? `${esc(p.age)} yrs` : 'Age not set'}${p.gender ? ` · ${esc(p.gender)}` : ''} ·
                       ${esc(VISION[p.vision] || '')} · ${esc(HEARING[p.hearing] || '')}</p>
                    <div class="pt-conds">${conds || '<span class="pt-cond none">No health issues listed</span>'}</div>
                    <small>${esc(needsText(p))}</small>
                    <div class="pt-actions">
                        ${s.id === activeId ? '' : `<button type="button" data-open="${esc(s.id)}">Show</button>`}
                        <button type="button" class="secondary" data-edit="${esc(s.id)}">Edit</button>
                        <button type="button" class="secondary" data-link="${esc(s.id)}">Copy setup link</button>
                    </div>
                </article>`;
            }).join('');
        }

        const switcher = $('patientSwitch');
        switcher.innerHTML = account.patients
            .map(s => `<option value="${esc(s.id)}" ${s.id === activeId ? 'selected' : ''}>${esc(s.patientName)}</option>`)
            .join('') + '<option value="__add">+ Add patient</option>';
        $('patientNameNav').textContent = activeId ? Auth.getProfile().patientName : 'No patient yet';
    }

    function switchTo(id) {
        Auth.switchPatient(id);
        // Every screen reads the active patient's medicines; a reload is the simplest way to swap them all.
        window.location.hash = '';
        window.location.reload();
    }

    function setupLink(patientId) {
        const account = Auth.getCaretaker();
        const url = new URL('index.html', document.baseURI);
        url.searchParams.set('caretaker', account.id);
        url.searchParams.set('patient', patientId);
        return url.href;
    }

    async function copyLink(patientId) {
        const link = setupLink(patientId);
        try {
            await navigator.clipboard.writeText(link);
            toast({ type: 'success', title: 'Setup link copied', message: 'Open it once on the patient\'s phone.', time: Care.nowTime12() });
        } catch (e) {
            prompt('Copy this link and open it on the patient\'s phone:', link);
        }
    }

    function openPatientModal(id) {
        editingId = id || null;
        const p = id ? Auth.getProfile(id) : { ...Auth.DEFAULT_PROFILE, patientName: '' };
        $('patientModalTitle').textContent = id ? `Edit ${p.patientName}` : 'Add a patient';
        $('pfSubmit').textContent = id ? 'Save changes' : 'Add patient';
        $('pfName').value = p.patientName;
        $('pfAge').value = p.age || '';
        $('pfGender').value = p.gender || '';
        $('pfVision').value = p.vision || 'good';
        $('pfHearing').value = p.hearing || 'good';
        $('pfLanguage').value = I18N.strings[p.language] ? p.language : 'ta';
        $('pfRepeat').value = p.repeatMinutes;
        $('pfMissed').value = p.missedAfterMinutes;
        $('pfVoice').checked = p.voice !== false;
        $('pfSample').checked = false;
        $('pfSampleWrap').hidden = !!id;
        conditionChips($('pfConditions'), p.conditions || []);
        $('pfVoiceNote').hidden = true;
        updateNeedsNote(false);
        $('patientModal').classList.add('open');
        $('pfName').focus();
    }

    function formProfile() {
        return {
            patientName: $('pfName').value.trim(),
            age: Number($('pfAge').value) || null,
            gender: $('pfGender').value,
            vision: $('pfVision').value,
            hearing: $('pfHearing').value,
            conditions: checkedConditions($('pfConditions')),
            language: $('pfLanguage').value,
            repeatMinutes: Math.max(1, Number($('pfRepeat').value) || 5),
            missedAfterMinutes: Math.max(5, Number($('pfMissed').value) || 30),
            voice: $('pfVoice').checked
        };
    }

    /** Age / eyesight / hearing changed: show what the screen will do, and suggest alarm settings. */
    function updateNeedsNote(suggest) {
        const p = formProfile();
        const n = Health.screenNeeds(p);
        if (suggest) {
            $('pfRepeat').value = n.repeatMinutes;
            $('pfVoice').checked = n.voice;
        }
        $('pfNeeds').textContent = needsText(p);
    }

    function savePatient(e) {
        e.preventDefault();
        const fields = formProfile();
        if (!fields.patientName) return;
        if (editingId) {
            const wasActive = Auth.activePatientId() === editingId;
            if (!wasActive) Auth.switchPatient(editingId);
            Auth.saveProfile({ ...Auth.getProfile(), ...fields });
            $('patientModal').classList.remove('open');
            if (!wasActive) switchTo(editingId);
            else {
                renderPatients();
                renderConnect();
            }
            return;
        }
        Auth.addPatient({ ...fields, sampleMeds: $('pfSample').checked });
        $('patientModal').classList.remove('open');
        switchTo(Auth.activePatientId());
    }

    function setupPatients() {
        setupLanguagePicker();
        $('addPatientBtn').addEventListener('click', () => openPatientModal(null));
        $('closePatient').addEventListener('click', () => $('patientModal').classList.remove('open'));
        $('patientForm').addEventListener('submit', savePatient);
        ['pfAge', 'pfVision', 'pfHearing'].forEach(id => $(id).addEventListener('change', () => updateNeedsNote(true)));
        $('pfConditions').addEventListener('change', () => updateNeedsNote(false));

        $('patientList').addEventListener('click', (e) => {
            const b = e.target.closest('button');
            if (!b) return;
            if (b.dataset.open) switchTo(b.dataset.open);
            if (b.dataset.edit) openPatientModal(b.dataset.edit);
            if (b.dataset.link) copyLink(b.dataset.link);
        });

        $('patientSwitch').addEventListener('change', (e) => {
            const value = e.target.value;
            if (value === '__add') {
                e.target.value = Auth.activePatientId() || '';
                openPatientModal(null);
            } else if (value !== Auth.activePatientId()) {
                switchTo(value);
            }
        });

        renderPatients();
    }

    // ───────────── my account ─────────────

    function fillAccount() {
        const a = Auth.getCaretaker();
        $('acctId').textContent = Auth.formatId(a.id);
        $('acctName').value = a.name;
        $('acctGender').value = a.gender || '';
        conditionChips($('acctConditions'), a.conditions || []);
        $('acctPassword').value = '';
        CloudSync.currentEmail().then(email => { $('acctEmail').value = email || 'Not signed in to the cloud'; });
    }

    function setupAccount() {
        fillAccount();
        $('accountForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const a = Auth.getCaretaker();
            const password = $('acctPassword').value;
            $('acctError').hidden = true;
            if (password) {
                try {
                    await CloudSync.changePassword(password);
                } catch (err) {
                    $('acctError').textContent = err.message;
                    $('acctError').hidden = false;
                    return;
                }
            }
            a.name = $('acctName').value.trim() || a.name;
            a.gender = $('acctGender').value;
            a.conditions = checkedConditions($('acctConditions'));
            Auth.saveCaretaker(a);
            fillAccount();
            $('acctSaved').hidden = false;
            setTimeout(() => { $('acctSaved').hidden = true; }, 2000);
        });
    }

    // ───────────── connect card ─────────────

    function renderConnect() {
        const a = Auth.getCaretaker();
        const pid = a.activePatientId;
        $('syncId').textContent = Auth.formatId(a.id);
        $('syncPatient').textContent = pid ? Auth.getProfile().patientName : 'a patient';
        $('syncCopy').disabled = !pid;
        $('syncLink').textContent = pid ? setupLink(pid) : 'Add a patient first.';
    }

    function setupConnect() {
        const labels = {
            off: 'Cloud sync is off',
            connecting: 'Connecting…',
            on: 'Connected. Alerts from your patients\' phones arrive here.',
            'not-configured': 'Supabase is not set up yet: add your project keys to supabase-config.js. Until then, phones only sync with this browser.',
            error: 'Sync problem'
        };
        window.addEventListener('sync-status', (e) => {
            const { status, detail } = e.detail;
            const text = labels[status] + (status === 'error' && detail ? `: ${detail}` : '');
            $('syncStatus').innerHTML = `<span class="sync-dot ${status}"></span> ${esc(text)}`;
        });
        $('syncCopy').addEventListener('click', () => {
            const pid = Auth.activePatientId();
            if (pid) copyLink(pid);
        });
        renderConnect();
    }

    // ───────────── boot ─────────────

    document.addEventListener('DOMContentLoaded', () => {
        Care.ensureFields();
        Dashboard.renderAll();

        // Everything already in the feed counts as seen.
        NotificationManager.notifications.forEach(n => seen.add(n.id));

        // Medicine form: "Used for" options.
        $('purpose').insertAdjacentHTML('beforeend', Health.allPurposes()
            .map(p => `<option value="${p.key}">Used for: ${esc(p.label)}${p.essential ? ' (important)' : ''}</option>`).join(''));

        setupPatients();
        setupAccount();
        setupConnect();

        $('logoutBtn').addEventListener('click', () => Auth.logout('caretaker'));

        // Patient screen open in another tab, or the other phone via sync.
        window.addEventListener('storage', (e) => {
            if (e.key === Auth.PROFILE_KEY || e.key === Auth.CARETAKER_KEY) {
                // Logged in on a new phone: the first patient just arrived from the cloud, load their medicines.
                if (!hadPatient && Auth.activePatientId()) {
                    window.location.reload();
                    return;
                }
                renderPatients();
                renderConnect();
                return;
            }
            const keys = [StorageManager.KEYS.MEDICINES, StorageManager.KEYS.HISTORY, Care.NOTIF_KEY];
            if (!keys.includes(e.key)) return;
            refresh();
            if (e.key === Care.NOTIF_KEY) {
                NotificationManager.notifications
                    .filter(n => n.fromPatient && !seen.has(n.id))
                    .reverse()
                    .forEach(announce);
            }
        });

        // Alerts raised in this tab (e.g. missed check below).
        window.addEventListener('care-alert', (e) => {
            refresh();
            announce(e.detail);
        });

        const hadPatient = !!Auth.activePatientId();
        CloudSync.init();

        // First visit, or "Add my first patient" from the login page.
        if (window.location.hash === '#addPatient') {
            openPatientModal(null);
        } else if (!Auth.getCaretaker().patients.length) {
            // A returning caretaker's patients may still be on their way from the cloud.
            setTimeout(() => {
                if (!Auth.getCaretaker().patients.length && !$('patientModal').classList.contains('open')) openPatientModal(null);
            }, CloudSync.status === 'not-configured' || CloudSync.status === 'off' ? 0 : 2500);
        }

        const runMissedCheck = () => {
            if (!Auth.activePatientId()) return;
            if (Care.checkMissed().length === 0) return;
            refresh();
        };
        runMissedCheck();
        setInterval(runMissedCheck, 30000);
    });
})();
