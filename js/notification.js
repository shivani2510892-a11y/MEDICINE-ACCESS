/**
 * Smart Medicine Management System - Notification Manager
 * Handles system notification permissions, background reminder alarms,
 * dynamic audio warning playback, and the notification drawer database.
 */

const NotificationManager = {
    notifications: [],
    audio: null,
    checkInterval: null,
    notifiedToday: {}, // Track notified: { 'YYYY-MM-DD-medId': true }

    /**
     * Load notifications from LocalStorage and start checks.
     */
    init() {
        this.loadNotifications();
        this.audio = document.getElementById('reminderAudio');

        // Load notified history from localStorage to survive page reload
        try {
            const savedNotified = localStorage.getItem('smartmed_notified_today');
            if (savedNotified) {
                this.notifiedToday = JSON.parse(savedNotified);
            }
        } catch (e) {
            console.error("Error loading notified cache", e);
        }

        // Request browser notification permissions
        this.requestPermission();

        // Start the background interval (runs every 10 seconds for snappy responses)
        this.startReminderCheck();
    },

    /**
     * Request browser push notification permission.
     */
    requestPermission() {
        if ('Notification' in window) {
            if (Notification.permission !== 'granted' && Notification.permission !== 'denied') {
                Notification.requestPermission();
            }
        }
    },

    /**
     * Load notifications list.
     */
    loadNotifications() {
        try {
            const data = localStorage.getItem('smartmed_notifications');
            if (data) {
                this.notifications = JSON.parse(data);
            } else {
                // Seed with initial notifications shown in design HTML
                this.notifications = [
                    {
                        id: 'notif-1',
                        type: 'reminder',
                        title: 'Morning Reminder',
                        message: 'Take Metformin, Calcium & Vitamin D.',
                        time: '08:00 AM',
                        date: new Date().toDateString(),
                        read: false
                    },
                    {
                        id: 'notif-2',
                        type: 'success',
                        title: 'Medicine Verified',
                        message: 'RFID Scan Successful.',
                        time: '08:02 AM',
                        date: new Date().toDateString(),
                        read: false
                    },
                    {
                        id: 'notif-3',
                        type: 'warning',
                        title: 'Low Stock Alert',
                        message: 'Vitamin D has only 5 tablets left.',
                        time: '08:05 AM',
                        date: new Date().toDateString(),
                        read: false
                    }
                ];
                this.saveNotifications();
            }
        } catch (e) {
            console.error("Failed to load notifications", e);
        }
    },

    saveNotifications() {
        try {
            localStorage.setItem('smartmed_notifications', JSON.stringify(this.notifications));
        } catch (e) {
            console.error("Failed to save notifications", e);
        }
    },

    /**
     * Create a notification.
     */
    trigger(title, message, type = 'reminder') {
        const settings = StorageManager.getSettings();

        // 1. Log into LocalStorage notification drawer
        const now = new Date();
        const newNotif = {
            id: 'notif-' + Math.random().toString(36).substr(2, 9),
            type: type, // 'reminder' | 'success' | 'warning'
            title: title,
            message: message,
            time: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true }),
            date: now.toDateString(),
            read: false
        };

        this.notifications.unshift(newNotif);
        // Limit to last 20 notifications to avoid clogging localStorage
        if (this.notifications.length > 20) {
            this.notifications.pop();
        }
        this.saveNotifications();

        // 2. Browser native push notification
        if (settings.notifications && 'Notification' in window && Notification.permission === 'granted') {
            const options = {
                body: message,
                icon: 'https://cdn-icons-png.flaticon.com/512/3004/3004458.png', // pill icon
                tag: 'smartmed-reminder'
            };
            const n = new Notification(title, options);
            n.onclick = () => {
                window.focus();
                n.close();
            };
        }

        // 3. Play alarm sound
        if (settings.sound) {
            this.playAlarm();
        }

        // 4. Trigger UI update
        if (window.Dashboard) {
            window.Dashboard.renderNotifications();
        }
    },

    /**
     * Play warning sound. Fallback to synthesizer if file does not exist.
     */
    playAlarm() {
        if (this.audio) {
            this.audio.play().catch(err => {
                console.log("Audio file play blocked/failed, using Web Audio synthesizer.", err);
                this.playSynthBeeps();
            });
        } else {
            this.playSynthBeeps();
        }
    },

    /**
     * Play synth beeps using Web Audio API (independent of mp3 assets).
     */
    playSynthBeeps() {
        try {
            const AudioContext = window.AudioContext || window.webkitAudioContext;
            if (!AudioContext) return;
            const ctx = new AudioContext();

            const playBeep = (startTime, duration, frequency) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.connect(gain);
                gain.connect(ctx.destination);

                osc.type = 'sine';
                osc.frequency.setValueAtTime(frequency, startTime);

                // Quick fade in and fade out
                gain.gain.setValueAtTime(0, startTime);
                gain.gain.linearRampToValueAtTime(0.2, startTime + 0.02);
                gain.gain.setValueAtTime(0.2, startTime + duration - 0.02);
                gain.gain.linearRampToValueAtTime(0, startTime + duration);

                osc.start(startTime);
                osc.stop(startTime + duration);
            };

            const now = ctx.currentTime;
            // High-pitched medical double-beep
            playBeep(now, 0.12, 987.77); // B5 note
            playBeep(now + 0.18, 0.12, 987.77);

            playBeep(now + 0.5, 0.12, 987.77);
            playBeep(now + 0.68, 0.12, 987.77);
        } catch (e) {
            console.error("Synthesizer audio error", e);
        }
    },

    /**
     * Check if reminder times have arrived.
     */
    startReminderCheck() {
        if (this.checkInterval) clearInterval(this.checkInterval);
        
        this.checkInterval = setInterval(() => {
            const now = new Date();
            const currentHourMin = now.toTimeString().substring(0, 5); // "HH:MM" (24-hour format)
            const todayStr = now.toDateString();

            const medicines = MedicineManager.getAll();
            const currentSessionName = Dashboard.getCurrentSessionName();

            medicines.forEach(med => {
                // Check if medicine matches current time, is pending, and matches current session
                if (med.reminderTime === currentHourMin && med.status === 'Pending' && med.session === currentSessionName) {
                    const cacheKey = `${todayStr}-${med.id}`;
                    if (!this.notifiedToday[cacheKey]) {
                        // Mark as notified for this minute to prevent multiple triggers in same minute
                        this.notifiedToday[cacheKey] = true;
                        localStorage.setItem('smartmed_notified_today', JSON.stringify(this.notifiedToday));

                        // Trigger notifications
                        const foodText = med.beforeFood ? 'Before Food' : 'After Food';
                        const patient = window.Auth ? Auth.getProfile().patientName : 'Patient';
                        this.trigger(
                            `💊 Medicine due now`,
                            `${patient} should take ${med.name} (${med.session} Session - ${foodText}) now.`,
                            'reminder'
                        );
                    }
                }
            });
        }, 10000); // Check every 10 seconds
    },

    /**
     * Check stock levels and log warnings.
     */
    checkLowStock() {
        const medicines = MedicineManager.getAll();
        
        // Track triggered low stock warnings to avoid repeating them endlessly on load
        const alertedStocks = {};

        medicines.forEach(med => {
            if (med.quantity <= 2) {
                this.trigger(
                    `🚨 Critical Low Stock`,
                    `${med.name} has only ${med.quantity} tablets left. Please refill immediately!`,
                    'warning'
                );
            } else if (med.quantity <= 5) {
                this.trigger(
                    `⚠️ Low Stock Alert`,
                    `${med.name} has only ${med.quantity} tablets left.`,
                    'warning'
                );
            }
        });
    },

    /**
     * Mark all notifications as read.
     */
    markAllAsRead() {
        this.notifications.forEach(n => n.read = true);
        this.saveNotifications();
        if (window.Dashboard) {
            window.Dashboard.renderNotifications();
        }
    },

    /**
     * Clear all notifications in the panel.
     */
    clearAll() {
        this.notifications = [];
        this.saveNotifications();
        if (window.Dashboard) {
            window.Dashboard.renderNotifications();
        }
    }
};

// Bind to window to allow access from other modules
window.NotificationManager = NotificationManager;
