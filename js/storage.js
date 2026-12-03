/**
 * Smart Medicine Management System - Storage Manager
 * Handles local persistence of medicines database, activity history, and user settings.
 */

const StorageManager = {
    // Medicines, history and the daily reset belong to the active patient.
    KEYS: {
        get MEDICINES() { return Auth.scopedKey('smartmed_medicines'); },
        get HISTORY() { return Auth.scopedKey('smartmed_history'); },
        SETTINGS: 'smartmed_settings',   // this phone's dashboard settings
        get LAST_DATE() { return Auth.scopedKey('smartmed_last_date'); }
    },

    /**
     * Retrieve all medicines. Returns null if not initialized.
     */
    getMedicines() {
        try {
            const data = localStorage.getItem(this.KEYS.MEDICINES);
            return data ? JSON.parse(data) : null;
        } catch (e) {
            console.error("Error reading medicines from localStorage", e);
            return null;
        }
    },

    /**
     * Save the entire medicine database array.
     */
    saveMedicines(medicines) {
        try {
            localStorage.setItem(this.KEYS.MEDICINES, JSON.stringify(medicines));
            if (window.CloudSync) CloudSync.onLocalMedicines(medicines);
        } catch (e) {
            console.error("Error writing medicines to localStorage", e);
        }
    },

    /**
     * Retrieve activity history logs.
     */
    getHistory() {
        try {
            const data = localStorage.getItem(this.KEYS.HISTORY);
            return data ? JSON.parse(data) : [];
        } catch (e) {
            console.error("Error reading history from localStorage", e);
            return [];
        }
    },

    /**
     * Save the entire history log array.
     */
    saveHistory(history) {
        try {
            localStorage.setItem(this.KEYS.HISTORY, JSON.stringify(history));
        } catch (e) {
            console.error("Error writing history to localStorage", e);
        }
    },

    /**
     * Append a single item to the top of the history feed.
     */
    addHistoryEntry(entry) {
        const history = this.getHistory();
        // Entry format: { id, name, rfid, session, status ('Taken' | 'Missed'), time (HH:MM AM/PM), date (locale string), createdAt }
        if (history.some(h => h.id === entry.id)) return; // deterministic ids (missed doses) may arrive twice
        if (!entry.createdAt) entry.createdAt = Date.now();
        history.unshift(entry);
        this.saveHistory(history);
        if (window.CloudSync) CloudSync.onLocalHistory(entry);
    },

    /**
     * Get system settings with default fallbacks.
     */
    getSettings() {
        try {
            const data = localStorage.getItem(this.KEYS.SETTINGS);
            const defaultSettings = {
                notifications: true,
                sound: true,
                darkMode: false,
                autoQuantity: true
            };
            return data ? { ...defaultSettings, ...JSON.parse(data) } : defaultSettings;
        } catch (e) {
            console.error("Error reading settings", e);
            return {
                notifications: true,
                sound: true,
                darkMode: false,
                autoQuantity: true
            };
        }
    },

    /**
     * Save user settings configurations.
     */
    saveSettings(settings) {
        try {
            localStorage.setItem(this.KEYS.SETTINGS, JSON.stringify(settings));
        } catch (e) {
            console.error("Error saving settings", e);
        }
    },

    /**
     * Check if a new day has arrived. If so, reset all medicine completion states
     * for the schedule, and log any un-taken medicines from yesterday as Missed.
     */
    checkDateReset() {
        const todayStr = new Date().toDateString(); // e.g. "Fri Jul 31 2026"
        const lastDate = localStorage.getItem(this.KEYS.LAST_DATE);

        if (lastDate !== todayStr) {
            const medicines = this.getMedicines();
            if (medicines && medicines.length > 0) {
                let updated = false;
                medicines.forEach(med => {
                    // Log remaining pending items from the previous tracked date as Missed
                    if (med.status === 'Pending' && lastDate) {
                        this.addHistoryEntry({
                            // Same id on every device, so a synced log does not get duplicates.
                            id: `hist-missed-${lastDate.replace(/\s+/g, '-')}-${med.id}`,
                            name: med.name,
                            rfid: med.rfid,
                            session: med.session,
                            status: 'Missed',
                            time: med.reminderTime || '08:00 AM',
                            date: lastDate
                        });
                    }
                    med.status = 'Pending';
                    updated = true;
                });
                if (updated) {
                    this.saveMedicines(medicines);
                }
            }
            localStorage.setItem(this.KEYS.LAST_DATE, todayStr);
        }
    }
};
