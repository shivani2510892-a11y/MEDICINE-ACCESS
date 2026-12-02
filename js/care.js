/**
 * Smart Medicine Management System - Shared care logic
 * Used by both the patient screen and the caretaker dashboard:
 *  - session / time helpers
 *  - sleeve slot numbers ("01", "03") and dose text on each medicine
 *  - caretaker alerts (taken / missed / wrong medicine)
 *  - missed-dose detection after the grace period
 *
 * Alerts are written to the same 'smartmed_notifications' list the caretaker
 * dashboard already renders. Another tab picks them up through the browser
 * 'storage' event; the same tab gets a 'care-alert' window event.
 */

const Care = {
    SESSIONS: ['Morning', 'Noon', 'Night'],
    SESSION_LABEL: { Morning: 'MORNING', Noon: 'AFTERNOON', Night: 'NIGHT' },
    NOTIF_KEY: 'smartmed_notifications',

    currentSession() {
        const hour = new Date().getHours();
        if (hour >= 6 && hour < 12) return 'Morning';
        if (hour >= 12 && hour < 18) return 'Noon';
        return 'Night';
    },

    greeting() {
        const hour = new Date().getHours();
        if (hour < 12) return 'GOOD MORNING!';
        if (hour < 17) return 'GOOD AFTERNOON!';
        return 'GOOD EVENING!';
    },

    to12h(hhmm) {
        if (!hhmm) return '';
        let [h, m] = hhmm.split(':').map(Number);
        const ampm = h >= 12 ? 'PM' : 'AM';
        h = h % 12 || 12;
        return `${h}:${String(m).padStart(2, '0')} ${ampm}`;
    },

    nowTime12() {
        return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
    },

    slotLabel(med) {
        return String(med.slot || 0).padStart(2, '0');
    },

    dateKey(dateStr = new Date().toDateString()) {
        return dateStr.replace(/\s+/g, '-');
    },

    /**
     * Give older stored medicines a sleeve slot number and dose text, and
     * reset Taken/Missed from an earlier day back to Pending. The per-medicine
     * statusDate matters once data syncs: another phone may hand us
     * yesterday's statuses after our own midnight reset already ran.
     */
    ensureFields() {
        const meds = MedicineManager.medicines;
        const today = new Date().toDateString();
        let changed = false;
        const used = new Set(meds.filter(m => m.slot).map(m => Number(m.slot)));
        meds.forEach(med => {
            if (!med.slot) {
                const fromId = /^med-(\d+)$/.exec(med.id);
                let slot = fromId ? Number(fromId[1]) : 1;
                while (used.has(slot)) slot++;
                used.add(slot);
                med.slot = slot;
                changed = true;
            }
            if (!med.dose) {
                med.dose = '1 tablet';
                changed = true;
            }
            if (!med.statusDate) {
                med.statusDate = today;
                changed = true;
            } else if (med.statusDate !== today && med.status !== 'Pending') {
                med.status = 'Pending';
                med.statusDate = today;
                changed = true;
            }
        });
        if (changed) StorageManager.saveMedicines(meds);
    },

    nextFreeSlot() {
        const used = MedicineManager.medicines.map(m => Number(m.slot) || 0);
        return (used.length ? Math.max(...used) : 0) + 1;
    },

    /** Re-read medicines from storage (another tab may have changed them). */
    reload() {
        const stored = StorageManager.getMedicines();
        if (stored) MedicineManager.medicines = stored;
        this.ensureFields();
    },

    sessionMeds(session) {
        return MedicineManager.getAll()
            .filter(m => m.session === session)
            .sort((a, b) => (a.slot || 0) - (b.slot || 0));
    },

    /** Earliest reminder time for a session, "HH:MM". */
    sessionTime(session) {
        const times = this.sessionMeds(session).map(m => m.reminderTime).sort();
        return times[0] || null;
    },

    /** Next session (after the current one) that has medicines. */
    nextSession() {
        const order = this.SESSIONS;
        const start = order.indexOf(this.currentSession());
        for (let i = 1; i <= order.length; i++) {
            const name = order[(start + i) % order.length];
            const time = this.sessionTime(name);
            if (time) return { name, time };
        }
        return null;
    },

    minutesSinceDue(med) {
        const [h, m] = (med.reminderTime || '08:00').split(':').map(Number);
        const due = new Date();
        due.setHours(h, m, 0, 0);
        return (Date.now() - due.getTime()) / 60000;
    },

    /** Send an alert to the caretaker's notification feed. type: success | warning | reminder */
    alertCaretaker(type, title, message, id) {
        let list = [];
        try {
            list = JSON.parse(localStorage.getItem(this.NOTIF_KEY) || '[]');
        } catch (e) { list = []; }

        // A fixed id (e.g. a missed dose) is raised once, even if two phones both detect it.
        if (id && list.some(n => n.id === id)) return null;

        const alert = {
            id: id || 'notif-' + Math.random().toString(36).slice(2, 11),
            type,
            title,
            message,
            time: this.nowTime12(),
            date: new Date().toDateString(),
            read: false,
            fromPatient: true,
            createdAt: Date.now()
        };
        list.unshift(alert);
        if (list.length > 30) list.length = 30;
        try {
            localStorage.setItem(this.NOTIF_KEY, JSON.stringify(list));
        } catch (e) { /* ignore */ }

        if (window.CloudSync) CloudSync.onLocalAlert(alert);
        window.dispatchEvent(new CustomEvent('care-alert', { detail: alert }));
        return alert;
    },

    medText(med) {
        return `Medicine ${this.slotLabel(med)} (${med.name})`;
    },

    /**
     * Mark pending doses as Missed once the grace period has passed,
     * and alert the caretaker. Returns the doses that were marked.
     */
    checkMissed() {
        this.reload();
        const profile = Auth.getProfile();
        const grace = Number(profile.missedAfterMinutes) || 30;
        const day = this.dateKey();
        const missed = [];

        MedicineManager.getAll().forEach(med => {
            if (med.status === 'Pending' && this.minutesSinceDue(med) >= grace) {
                // Fixed ids: the patient's and caretaker's phones may both run this check.
                MedicineManager.markMissed(med.id, `hist-missed-${day}-${med.id}`);
                missed.push(med);
            }
        });

        this.SESSIONS.forEach(session => {
            const inSession = missed.filter(m => m.session === session);
            if (!inSession.length) return;
            const list = inSession.map(m => this.medText(m)).join(', ');
            this.alertCaretaker(
                'warning',
                '🚨 Medicine MISSED',
                `${profile.patientName} has not taken ${list} (${session.toLowerCase()}). More than ${grace} minutes late.`,
                `missed-${day}-${session}`
            );
        });
        return missed;
    }
};

window.Care = Care;
