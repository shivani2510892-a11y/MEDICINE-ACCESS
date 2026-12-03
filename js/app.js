/**
 * Smart Medicine Management System - App Launcher & Event Coordinator
 * Binds UI listeners, controls modal flows, coordinates search/filters,
 * settings synchronization, and executes the simulated RFID scanner rules.
 */

// Track modal state
let editingMedId = null;

// Expose action helpers to global scope for HTML inline calls
window.appMarkTaken = function (id) {
    const med = MedicineManager.markTaken(id);
    if (med) {
        // Trigger low stock check
        if (med.quantity <= 5) {
            NotificationManager.checkLowStock();
        }
        Dashboard.renderAll();
    }
};

window.appMarkMissed = function (id) {
    if (MedicineManager.markMissed(id)) {
        Dashboard.renderAll();
    }
};

window.appMarkPending = function (id) {
    if (MedicineManager.markPending(id)) {
        Dashboard.renderAll();
    }
};

window.appDeleteMedicine = function (id) {
    const med = MedicineManager.medicines.find(m => m.id === id);
    if (!med) return;

    const confirmed = confirm(`Are you sure you want to delete ${med.name} (${med.session})?`);
    if (confirmed) {
        MedicineManager.delete(id);
        Dashboard.renderAll();
    }
};

window.appOpenEditModal = function (id) {
    const med = MedicineManager.medicines.find(m => m.id === id);
    if (!med) return;

    editingMedId = id;
    
    // Fill the form fields
    document.getElementById('medicineName').value = med.name;
    document.getElementById('rfidTag').value = med.rfid;
    document.getElementById('slotNumber').value = med.slot || '';
    document.getElementById('dose').value = med.dose || '1 tablet';
    document.getElementById('purpose').value = med.purpose || '';
    document.getElementById('quantity').value = med.quantity;
    document.getElementById('reminderTime').value = med.reminderTime;
    document.getElementById('session').value = med.session;
    document.getElementById('food').value = med.beforeFood ? 'Before Food' : 'After Food';

    // Change title and button text
    const modal = document.getElementById('medicineModal');
    modal.querySelector('h2').textContent = 'Edit Medicine Details';
    modal.querySelector('button[type="submit"]').textContent = 'Update Medicine';
    
    modal.classList.add('open');
};

// Main DOM Content Loaded Listener
document.addEventListener('DOMContentLoaded', () => {
    // ════════ 1. Initialize Modules ════════
    StorageManager.checkDateReset();
    MedicineManager.init();
    NotificationManager.init();
    Dashboard.init();

    // Setup filter dynamically in table actions header
    setupFilters();

    // ════════ 2. Dark Mode and Theme Setup ════════
    const settings = StorageManager.getSettings();
    applyTheme(settings.darkMode);

    // Sync Settings Form Toggles on Load
    const switches = document.querySelectorAll('#settings .switch input');
    if (switches.length >= 4) {
        switches[0].checked = settings.notifications;
        switches[1].checked = settings.sound;
        switches[2].checked = settings.darkMode;
        switches[3].checked = settings.autoQuantity;

        // Notification Switch
        switches[0].addEventListener('change', (e) => {
            updateSetting('notifications', e.target.checked);
        });

        // Sound Switch
        switches[1].addEventListener('change', (e) => {
            updateSetting('sound', e.target.checked);
        });

        // Settings Dark Mode Switch
        switches[2].addEventListener('change', (e) => {
            const isDark = e.target.checked;
            updateSetting('darkMode', isDark);
            applyTheme(isDark);
            
            // Sync top navbar icon
            const themeBtnIcon = document.querySelector('#themeBtn i');
            if (themeBtnIcon) {
                themeBtnIcon.className = isDark ? 'fa-solid fa-sun' : 'fa-solid fa-moon';
            }
        });

        // Auto Quantity Switch
        switches[3].addEventListener('change', (e) => {
            updateSetting('autoQuantity', e.target.checked);
        });
    }

    // Top Navbar Theme Button Click
    const themeBtn = document.getElementById('themeBtn');
    if (themeBtn) {
        // Init icon class
        themeBtn.querySelector('i').className = settings.darkMode ? 'fa-solid fa-sun' : 'fa-solid fa-moon';
        
        themeBtn.addEventListener('click', () => {
            const currentSettings = StorageManager.getSettings();
            const newDark = !currentSettings.darkMode;
            
            updateSetting('darkMode', newDark);
            applyTheme(newDark);
            
            // Sync settings switch
            const darkSwitch = document.querySelector('#settings .switch input:nth-of-type(1)'); // or by selector
            const targetSwitch = document.getElementById('darkModeSwitch');
            if (targetSwitch) {
                targetSwitch.checked = newDark;
            } else if (switches[2]) {
                switches[2].checked = newDark;
            }

            themeBtn.querySelector('i').className = newDark ? 'fa-solid fa-sun' : 'fa-solid fa-moon';
        });
    }

    // ════════ 3. Modals Functionality ════════
    
    // Add/Edit Medicine Modal Opening
    const addMedBtn = document.getElementById('addMedicineBtn');
    const openAddMedBtn = document.getElementById('openAddMedicine');
    const medModal = document.getElementById('medicineModal');
    const closeMedBtn = document.querySelector('.closeMedicine');
    const medForm = document.getElementById('medicineForm');

    const openNewMedModal = () => {
        editingMedId = null;
        medForm.reset();
        
        // Default time to current time
        const now = new Date();
        const timeStr = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`;
        document.getElementById('reminderTime').value = timeStr;
        if (window.Care) document.getElementById('slotNumber').value = Care.nextFreeSlot();
        document.getElementById('dose').value = '1 tablet';
        document.getElementById('purpose').value = '';

        medModal.querySelector('h2').textContent = 'Add New Medicine';
        medModal.querySelector('button[type="submit"]').textContent = 'Save Medicine';
        medModal.classList.add('open');
    };

    if (addMedBtn) addMedBtn.addEventListener('click', openNewMedModal);
    if (openAddMedBtn) openAddMedBtn.addEventListener('click', openNewMedModal);

    if (closeMedBtn) {
        closeMedBtn.addEventListener('click', () => {
            medModal.classList.remove('open');
        });
    }

    // Form Submission for Add / Edit
    if (medForm) {
        medForm.addEventListener('submit', (e) => {
            e.preventDefault();

            const name = document.getElementById('medicineName').value;
            const rfid = document.getElementById('rfidTag').value || ('uid-' + Math.random().toString(36).substr(2, 6));
            const quantity = document.getElementById('quantity').value || 30;
            const reminderTime = document.getElementById('reminderTime').value || '08:00';
            const session = document.getElementById('session').value;
            const food = document.getElementById('food').value;
            const beforeFood = (food === 'Before Food');

            const slot = document.getElementById('slotNumber').value;
            const dose = document.getElementById('dose').value;

            // Empty = decide from the name (js/health.js), so the caretaker never has to sort medicines.
            const purpose = document.getElementById('purpose').value || Health.guessPurpose(name);

            const medData = { name, rfid, quantity, reminderTime, session, beforeFood, slot, dose, purpose };

            if (editingMedId) {
                MedicineManager.update(editingMedId, medData);
            } else {
                MedicineManager.add(medData);
            }

            medModal.classList.remove('open');
            medForm.reset();
            Dashboard.renderAll();
            
            // Re-sync stock levels alarm
            NotificationManager.checkLowStock();
        });
    }

    // RFID Simulator Modal Opening
    const scanBtn = document.getElementById('scanBtn');
    const rfidModal = document.getElementById('rfidModal');
    const closeModal = document.querySelector('.closeModal');
    const simulateRFIDBtn = document.getElementById('simulateRFID');
    const rfidSelect = document.getElementById('rfidMedicine');
    const scanResult = document.getElementById('scanResult');

    if (scanBtn) {
        scanBtn.addEventListener('click', () => {
            // Populate select box with current unique medicines
            if (rfidSelect) {
                const uniqueMeds = [];
                const seen = new Set();
                
                MedicineManager.getAll().forEach(m => {
                    const name = m.name;
                    if (!seen.has(name)) {
                        seen.add(name);
                        uniqueMeds.push(m);
                    }
                });

                rfidSelect.innerHTML = '';
                if (uniqueMeds.length === 0) {
                    rfidSelect.innerHTML = '<option value="">No medicines in database</option>';
                } else {
                    uniqueMeds.forEach(m => {
                        rfidSelect.innerHTML += `<option value="${m.rfid}">${m.name} (UID: ${m.rfid})</option>`;
                    });
                }
            }

            if (scanResult) scanResult.innerHTML = '';
            rfidModal.classList.add('open');
        });
    }

    if (closeModal) {
        closeModal.addEventListener('click', () => {
            rfidModal.classList.remove('open');
        });
    }

    // Close Modals on Outer Click
    window.addEventListener('click', (e) => {
        if (e.target === medModal) {
            medModal.classList.remove('open');
        }
        if (e.target === rfidModal) {
            rfidModal.classList.remove('open');
        }
    });

    // RFID Verification Logic
    if (simulateRFIDBtn && rfidSelect) {
        simulateRFIDBtn.addEventListener('click', () => {
            const selectedRFID = rfidSelect.value;
            if (!selectedRFID) {
                scanResult.innerHTML = `<div class="scan-alert danger"><i class="fa-solid fa-circle-xmark"></i> Please select a medicine.</div>`;
                return;
            }

            const currentSession = Dashboard.getCurrentSessionName();
            const allMeds = MedicineManager.getAll();

            // Find all session configurations for this scanned RFID
            const matches = allMeds.filter(m => m.rfid === selectedRFID);
            
            if (matches.length === 0) {
                scanResult.innerHTML = `<div class="scan-alert danger"><i class="fa-solid fa-circle-xmark"></i> Unregistered RFID card.</div>`;
                return;
            }

            // Check if any matching entry belongs to current session
            const currentSessionMatch = matches.find(m => m.session === currentSession);

            if (currentSessionMatch) {
                // SUCCESS: Correct medicine scanned during correct time session!
                if (currentSessionMatch.status === 'Taken') {
                    scanResult.innerHTML = `
                        <div class="scan-alert ok">
                            <i class="fa-solid fa-circle-check"></i>
                            <div>
                                <strong>Already Taken</strong>
                                <p>${currentSessionMatch.name} was already checked off for the ${currentSession} session.</p>
                            </div>
                        </div>
                    `;
                } else {
                    // Mark as taken
                    window.appMarkTaken(currentSessionMatch.id);
                    NotificationManager.trigger(
                        `✅ RFID Scan Successful`, 
                        `${currentSessionMatch.name} verified and taken for ${currentSession} session.`, 
                        'success'
                    );

                    scanResult.innerHTML = `
                        <div class="scan-alert ok">
                            <i class="fa-solid fa-circle-check"></i>
                            <div>
                                <strong>Correct Medicine Verified</strong>
                                <p>${currentSessionMatch.name} marked as Taken for the ${currentSession} session.</p>
                            </div>
                        </div>
                    `;
                }
            } else {
                // FAILURE: Wrong session! Explain scheduled slots.
                const firstMatch = matches[0];
                const validSessions = matches.map(m => m.session).join(', ');

                scanResult.innerHTML = `
                    <div class="scan-alert danger">
                        <i class="fa-solid fa-triangle-exclamation"></i>
                        <div>
                            <strong>Wrong Session Alert</strong>
                            <p>${firstMatch.name} is scheduled for: <strong>${validSessions}</strong>.</p>
                            <p>Current active session is <strong>${currentSession}</strong>.</p>
                        </div>
                    </div>
                `;

                NotificationManager.trigger(
                    `🚨 Wrong Session Scanned`,
                    `${firstMatch.name} scanned during ${currentSession} session (belongs to ${validSessions}).`,
                    'warning'
                );
            }
            Dashboard.renderAll();
        });
    }

    // ════════ 4. Notification Panel Drawer ════════
    const notifBtn = document.getElementById('notificationBtn');
    const closeNotifBtn = document.getElementById('closeNotification');
    const notifPanel = document.getElementById('notificationPanel');

    if (notifBtn && notifPanel) {
        notifBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            notifPanel.classList.toggle('open');
            
            // Mark all read when opening drawer
            if (notifPanel.classList.contains('open')) {
                NotificationManager.markAllAsRead();
            }
        });
    }

    if (closeNotifBtn && notifPanel) {
        closeNotifBtn.addEventListener('click', () => {
            notifPanel.classList.remove('open');
        });
    }

    // Close notification panel if clicking elsewhere
    document.addEventListener('click', (e) => {
        if (notifPanel && notifPanel.classList.contains('open')) {
            if (!notifPanel.contains(e.target) && e.target !== notifBtn && !notifBtn.contains(e.target)) {
                notifPanel.classList.remove('open');
            }
        }
    });

    // ════════ 5. Test Buttons ════════
    const testNotifyBtn = document.getElementById('notifyBtn');
    if (testNotifyBtn) {
        testNotifyBtn.addEventListener('click', () => {
            NotificationManager.trigger(
                "💊 System Notification Test",
                "This is a demonstration of the SmartMed browser push and audio notification alert system.",
                "reminder"
            );
        });
    }

    // ════════ 6. Menu Active Highlights ════════
    const menuItems = document.querySelectorAll('.sidebar .menu li');
    menuItems.forEach(item => {
        item.addEventListener('click', () => {
            menuItems.forEach(el => el.classList.remove('active'));
            item.classList.add('active');
        });
    });

    // ════════ 7. Mobile Sidebar Toggles ════════
    const menuToggle = document.getElementById('menuToggle');
    const closeSidebar = document.getElementById('closeSidebar');
    const sidebar = document.querySelector('.sidebar');

    if (menuToggle && sidebar) {
        menuToggle.addEventListener('click', (e) => {
            e.stopPropagation();
            sidebar.classList.add('open');
        });
    }

    if (closeSidebar && sidebar) {
        closeSidebar.addEventListener('click', () => {
            sidebar.classList.remove('open');
        });
    }

    // Close sidebar on menu link click (convenience for mobile page anchors)
    const sidebarLinks = document.querySelectorAll('.sidebar .menu a');
    sidebarLinks.forEach(link => {
        link.addEventListener('click', () => {
            if (sidebar) sidebar.classList.remove('open');
        });
    });

    // Close sidebar when clicking outside it
    document.addEventListener('click', (e) => {
        if (sidebar && sidebar.classList.contains('open')) {
            if (!sidebar.contains(e.target) && e.target !== menuToggle && !menuToggle.contains(e.target)) {
                sidebar.classList.remove('open');
            }
        }
    });
});

/**
 * Apply Dark Mode class.
 */
function applyTheme(isDark) {
    if (isDark) {
        document.body.classList.add('dark-mode');
    } else {
        document.body.classList.remove('dark-mode');
    }
}

/**
 * Save setting and update.
 */
function updateSetting(key, val) {
    const settings = StorageManager.getSettings();
    settings[key] = val;
    StorageManager.saveSettings(settings);
}

/**
 * Dynamically inject Search Filters & Sort into the table actions wrapper.
 * Statically updating index.html is also done, but we build fallback bindings.
 */
function setupFilters() {
    const searchBox = document.querySelector('.table-actions .search-box');
    if (!searchBox) return;

    // Check if filters are already in HTML, if not, create them
    if (!document.getElementById('filterSession')) {
        const filterGroup = document.createElement('div');
        filterGroup.className = 'filter-group';
        filterGroup.innerHTML = `
            <select id="filterSession" class="filter-select">
                <option value="all">All Sessions</option>
                <option value="Morning">Morning</option>
                <option value="Noon">Noon</option>
                <option value="Night">Night</option>
            </select>
            <select id="filterStatus" class="filter-select">
                <option value="all">All Statuses</option>
                <option value="Pending">Pending</option>
                <option value="Taken">Taken</option>
                <option value="Missed">Missed</option>
            </select>
            <select id="sortMedicine" class="filter-select">
                <option value="name">Sort by Name</option>
                <option value="quantity">Sort by Quantity</option>
                <option value="time">Sort by Time</option>
            </select>
        `;

        // Insert after search box
        searchBox.parentNode.insertBefore(filterGroup, searchBox.nextSibling);
    }

    // Attach listeners
    const searchInput = document.getElementById('searchMedicine');
    const filterSession = document.getElementById('filterSession');
    const filterStatus = document.getElementById('filterStatus');
    const sortMedicine = document.getElementById('sortMedicine');

    if (searchInput) searchInput.addEventListener('input', () => Dashboard.renderTable());
    if (filterSession) filterSession.addEventListener('change', () => Dashboard.renderTable());
    if (filterStatus) filterStatus.addEventListener('change', () => Dashboard.renderTable());
    if (sortMedicine) sortMedicine.addEventListener('change', () => Dashboard.renderTable());
}
