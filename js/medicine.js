/**
 * Smart Medicine Management System - Medicine Manager
 * Handles database operations: seeding, adding, editing, deleting,
 * marking taken/missed, and auto-syncing stock levels by medicine name.
 */

const MedicineManager = {
    medicines: [],

    /**
     * Initialize the medicine database.
     * Seeds with default medicines if no records exist in storage.
     */
    init() {
        // Reset status if it's a new day
        StorageManager.checkDateReset();

        const stored = StorageManager.getMedicines();
        if (stored) {
            this.medicines = stored;
        } else if (Auth.activePatientId() && Auth.getProfile().sampleMeds) {
            // "Add sample medicines" was ticked when the patient was added.
            this.seedDefaultMedicines();
        } else {
            this.medicines = [];
            if (Auth.activePatientId()) StorageManager.saveMedicines(this.medicines);
        }
    },

    /**
     * Seeds the initial database of medicines.
     */
    seedDefaultMedicines() {
        const defaultMeds = [
            // Morning Slot (4 doses)
            {
                id: 'med-1',
                name: 'Metformin',
                rfid: '04:8f:ed:5e:be:2a:81',
                quantity: 30,
                session: 'Morning',
                beforeFood: true,
                reminderTime: '08:00', // 8:00 AM
                status: 'Pending'
            },
            {
                id: 'med-2',
                name: 'Amlodipine',
                rfid: '04:ec:cd:5e:be:2a:81',
                quantity: 20,
                session: 'Morning',
                beforeFood: false,
                reminderTime: '08:00', // 8:00 AM
                status: 'Pending'
            },
            {
                id: 'med-3',
                name: 'Calcium',
                rfid: '04:18:f7:5e:be:2a:81',
                quantity: 45,
                session: 'Morning',
                beforeFood: false,
                reminderTime: '08:00', // 8:00 AM
                status: 'Pending'
            },
            {
                id: 'med-4',
                name: 'Vitamin D',
                rfid: '04:64:df:5e:be:2a:81',
                quantity: 5, // Seeded as 5 so that low stock alert displays immediately
                session: 'Morning',
                beforeFood: false,
                reminderTime: '08:00', // 8:00 AM
                status: 'Pending'
            },
            // Noon Slot (1 dose)
            {
                id: 'med-5',
                name: 'Calcium',
                rfid: '04:18:f7:5e:be:2a:81',
                quantity: 45,
                session: 'Noon',
                beforeFood: false,
                reminderTime: '13:00', // 1:00 PM
                status: 'Pending'
            },
            // Night Slot (3 doses)
            {
                id: 'med-6',
                name: 'Metformin',
                rfid: '04:8f:ed:5e:be:2a:81',
                quantity: 30,
                session: 'Night',
                beforeFood: true,
                reminderTime: '20:00', // 8:00 PM
                status: 'Pending'
            },
            {
                id: 'med-7',
                name: 'Calcium',
                rfid: '04:18:f7:5e:be:2a:81',
                quantity: 45,
                session: 'Night',
                beforeFood: false,
                reminderTime: '20:00', // 8:00 PM
                status: 'Pending'
            },
            {
                id: 'med-8',
                name: 'Aspirin',
                rfid: '04:eb:d8:5e:be:2a:81',
                quantity: 15,
                session: 'Night',
                beforeFood: false,
                reminderTime: '20:00', // 8:00 PM
                status: 'Pending'
            }
        ];

        this.medicines = defaultMeds;
        StorageManager.saveMedicines(this.medicines);
    },

    /**
     * Get all medicine database entries.
     */
    getAll() {
        return this.medicines;
    },

    /**
     * Add a new medicine session schedule entry.
     */
    add(medData) {
        const newMed = {
            id: 'med-' + Math.random().toString(36).substr(2, 9),
            name: medData.name.trim(),
            rfid: medData.rfid.trim(),
            quantity: parseInt(medData.quantity) || 0,
            session: medData.session,
            beforeFood: medData.beforeFood,
            reminderTime: medData.reminderTime || '08:00',
            slot: parseInt(medData.slot) || (window.Care ? Care.nextFreeSlot() : this.medicines.length + 1),
            dose: (medData.dose || '1 tablet').trim(),
            purpose: medData.purpose || (window.Health ? Health.guessPurpose(medData.name) : 'other'),
            status: 'Pending'
        };

        this.medicines.push(newMed);
        
        // Sync quantities across all medicines sharing the same name
        this.syncQuantityByName(newMed.name, newMed.quantity);

        StorageManager.saveMedicines(this.medicines);
        return newMed;
    },

    /**
     * Update an existing medicine session schedule.
     */
    update(id, updatedData) {
        const medIndex = this.medicines.findIndex(m => m.id === id);
        if (medIndex === -1) return null;

        const oldName = this.medicines[medIndex].name;
        const newName = updatedData.name.trim();
        const newQty = parseInt(updatedData.quantity) || 0;

        // Update the core data
        this.medicines[medIndex] = {
            ...this.medicines[medIndex],
            name: newName,
            rfid: updatedData.rfid.trim(),
            quantity: newQty,
            session: updatedData.session,
            beforeFood: updatedData.beforeFood,
            reminderTime: updatedData.reminderTime,
            slot: parseInt(updatedData.slot) || this.medicines[medIndex].slot,
            dose: (updatedData.dose || this.medicines[medIndex].dose || '1 tablet').trim(),
            purpose: updatedData.purpose || this.medicines[medIndex].purpose || 'other'
        };

        // Sync quantities
        this.syncQuantityByName(newName, newQty);
        
        // If the name changed, we should also update any old ones
        if (oldName.toLowerCase() !== newName.toLowerCase()) {
            this.syncQuantityByName(oldName, newQty);
        }

        StorageManager.saveMedicines(this.medicines);
        return this.medicines[medIndex];
    },

    /**
     * Delete a medicine session schedule.
     */
    delete(id) {
        const medIndex = this.medicines.findIndex(m => m.id === id);
        if (medIndex === -1) return false;

        this.medicines.splice(medIndex, 1);
        StorageManager.saveMedicines(this.medicines);
        return true;
    },

    /**
     * Synchronizes stock quantities for all records sharing the same medicine name.
     */
    syncQuantityByName(name, qty) {
        const targetName = name.toLowerCase();
        this.medicines.forEach(m => {
            if (m.name.toLowerCase() === targetName) {
                m.quantity = qty;
            }
        });
    },

    /**
     * Mark a medicine session as taken.
     */
    markTaken(id) {
        const med = this.medicines.find(m => m.id === id);
        if (!med) return null;

        med.status = 'Taken';
        med.statusDate = new Date().toDateString();

        // Check settings to see if auto quantity reduction is enabled
        const settings = StorageManager.getSettings();
        if (settings.autoQuantity) {
            const newQty = Math.max(0, med.quantity - 1);
            this.syncQuantityByName(med.name, newQty);
        }

        StorageManager.saveMedicines(this.medicines);

        // Add history log entry
        StorageManager.addHistoryEntry({
            id: 'hist-' + Math.random().toString(36).substr(2, 9),
            name: med.name,
            rfid: med.rfid,
            session: med.session,
            status: 'Taken',
            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true }),
            date: new Date().toDateString()
        });

        return med;
    },

    /**
     * Mark a medicine session as missed.
     */
    markMissed(id, histId) {
        const med = this.medicines.find(m => m.id === id);
        if (!med) return null;

        med.status = 'Missed';
        med.statusDate = new Date().toDateString();
        StorageManager.saveMedicines(this.medicines);

        // Add history log entry
        StorageManager.addHistoryEntry({
            id: histId || 'hist-' + Math.random().toString(36).substr(2, 9),
            name: med.name,
            rfid: med.rfid,
            session: med.session,
            status: 'Missed',
            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true }),
            date: new Date().toDateString()
        });

        return med;
    },

    /**
     * Reset status of a medicine session back to pending.
     */
    markPending(id) {
        const med = this.medicines.find(m => m.id === id);
        if (!med) return null;

        med.status = 'Pending';
        med.statusDate = new Date().toDateString();
        StorageManager.saveMedicines(this.medicines);
        return med;
    }
};
