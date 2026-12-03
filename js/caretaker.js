/**
 * Smart Medicine Management System - Caretaker live layer
 * Loaded after app.js on caretaker.html.
 *  - shows live toasts + browser notifications when the patient takes,
 *    misses, or scans the wrong medicine (from another tab via 'storage',
 *    or this tab via 'care-alert')
 *  - runs the missed-dose check so alerts fire even if the patient screen is closed
 *  - patient & alarm settings form, logout
 */

(function () {
    const seen = new Set();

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

    function toast(alert) {
        const stack = document.getElementById('toastStack');
        if (!stack) return;
        const el = document.createElement('div');
        el.className = `toast ${alert.type}`;
        el.innerHTML = `<strong>${esc(alert.title)}</strong><p>${esc(alert.message)}</p><small>${esc(alert.time)}</small>`;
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

    function fillCareForm() {
        const p = Auth.getProfile();
        document.getElementById('cfPatientName').value = p.patientName;
        document.getElementById('cfCaretakerName').value = p.caretakerName;
        document.getElementById('cfRepeat').value = p.repeatMinutes;
        document.getElementById('cfMissed').value = p.missedAfterMinutes;
        document.getElementById('cfPin').value = p.caretakerPin;
        document.getElementById('cfVoice').checked = !!p.voice;
        document.getElementById('cfLanguage').value = I18N.strings[p.language] ? p.language : 'en';
        document.getElementById('patientNameNav').textContent = p.patientName;
    }

    function setupLanguagePicker() {
        Voice.init();
        const select = document.getElementById('cfLanguage');
        const note = document.getElementById('cfVoiceNote');
        select.innerHTML = I18N.languages
            .map(l => `<option value="${l.code}">${esc(l.native)}${l.native !== l.name ? ` (${l.name})` : ''}</option>`)
            .join('');

        document.getElementById('cfHear').addEventListener('click', async () => {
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

    function patientLink(code) {
        return new URL(`index.html?code=${encodeURIComponent(code)}`, document.baseURI).href;
    }

    function setupSyncCard() {
        const codeInput = document.getElementById('syncCode');
        const statusEl = document.getElementById('syncStatus');
        const linkEl = document.getElementById('syncLink');
        const labels = {
            off: 'Cloud sync is off',
            connecting: 'Connecting…',
            on: 'Connected. Alerts from the patient\'s phone arrive here.',
            'not-configured': 'Firebase is not set up yet: add your project keys to firebase-config.js.',
            error: 'Sync problem'
        };

        const showCode = () => {
            const code = CloudSync.getCode();
            codeInput.value = code ? CloudSync.formatCode(code) : '';
            linkEl.hidden = !code;
            if (code) linkEl.textContent = `Patient link: ${patientLink(code)}`;
        };

        window.addEventListener('sync-status', (e) => {
            const { status, detail } = e.detail;
            const text = labels[status] + (status === 'error' && detail ? `: ${detail}` : '');
            statusEl.innerHTML = `<span class="sync-dot ${status}"></span> ${esc(text)}`;
        });

        const connect = (code) => {
            CloudSync.setCode(code);
            showCode();
            CloudSync.init();
        };

        document.getElementById('syncConnect').addEventListener('click', () => {
            if (!CloudSync.normalizeCode(codeInput.value)) {
                codeInput.focus();
                return;
            }
            connect(codeInput.value);
        });
        document.getElementById('syncNew').addEventListener('click', () => {
            if (CloudSync.getCode() && !confirm('Make a new care code? The patient\'s phone will need the new link.')) return;
            connect(CloudSync.newCode());
        });
        document.getElementById('syncCopy').addEventListener('click', async () => {
            const code = CloudSync.getCode();
            if (!code) {
                alert('Create or enter a care code first.');
                return;
            }
            try {
                await navigator.clipboard.writeText(patientLink(code));
                alert('Patient link copied. Open it once on the patient\'s phone.');
            } catch (e) {
                prompt('Copy this link and open it on the patient\'s phone:', patientLink(code));
            }
        });
        document.getElementById('syncOff').addEventListener('click', () => {
            CloudSync.setCode('');
            CloudSync.stop();
            CloudSync.setStatus('off');
            showCode();
        });

        showCode();
    }

    document.addEventListener('DOMContentLoaded', () => {
        Care.ensureFields();
        Dashboard.renderAll();

        // Everything already in the feed counts as seen.
        NotificationManager.notifications.forEach(n => seen.add(n.id));

        setupLanguagePicker();
        fillCareForm();

        document.getElementById('careForm').addEventListener('submit', (e) => {
            e.preventDefault();
            const p = Auth.getProfile();
            p.patientName = document.getElementById('cfPatientName').value.trim() || p.patientName;
            p.caretakerName = document.getElementById('cfCaretakerName').value.trim();
            p.repeatMinutes = Math.max(1, Number(document.getElementById('cfRepeat').value) || 5);
            p.missedAfterMinutes = Math.max(5, Number(document.getElementById('cfMissed').value) || 30);
            p.caretakerPin = document.getElementById('cfPin').value.trim() || p.caretakerPin;
            p.voice = document.getElementById('cfVoice').checked;
            p.language = document.getElementById('cfLanguage').value;
            Auth.saveProfile(p);
            fillCareForm();
            const saved = document.getElementById('cfSaved');
            saved.hidden = false;
            setTimeout(() => { saved.hidden = true; }, 2000);
        });

        document.getElementById('logoutBtn').addEventListener('click', () => Auth.logout('caretaker'));

        // Patient screen open in another tab / window on this device.
        window.addEventListener('storage', (e) => {
            if (e.key === Auth.PROFILE_KEY) {
                fillCareForm();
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

        setupSyncCard();
        CloudSync.init();

        const runMissedCheck = () => {
            if (Care.checkMissed().length === 0) return;
            refresh();
        };
        runMissedCheck();
        setInterval(runMissedCheck, 30000);
    });
})();
