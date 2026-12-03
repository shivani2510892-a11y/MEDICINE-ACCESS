/**
 * Smart Medicine Management System - Spoken prompts
 *
 * Speaks in the patient's language with the phone's built-in text-to-speech
 * (Android: Google Text-to-speech, which has Tamil, Telugu, Malayalam,
 * Kannada, Hindi, Bengali, Marathi and Gujarati voices).
 *
 * If the phone has no voice for that language, callers fall back to beeps,
 * so an alarm is never silent.
 */

const Voice = {
    voices: [],
    loaded: false,
    loopTimer: null,
    looping: false,
    rate: 0.85,          // set per patient from Health.screenNeeds (slower for older listeners)

    supported() {
        return 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
    },

    init() {
        if (!this.supported()) return;
        const load = () => {
            this.voices = window.speechSynthesis.getVoices() || [];
            if (this.voices.length) this.loaded = true;
        };
        load();
        if (window.speechSynthesis.addEventListener) {
            window.speechSynthesis.addEventListener('voiceschanged', load);
        } else {
            window.speechSynthesis.onvoiceschanged = load;
        }
    },

    /** Best installed voice for a BCP-47 tag such as 'ta-IN'. */
    find(tag) {
        const want = tag.toLowerCase();
        const base = want.split('-')[0];
        const norm = v => String(v.lang || '').replace('_', '-').toLowerCase();
        return this.voices.find(v => norm(v) === want) ||
            this.voices.find(v => norm(v).split('-')[0] === base) || null;
    },

    /**
     * true / false once the voice list is known; null while it is still loading
     * (some Android builds report voices late), in which case we just try.
     */
    hasVoice(tag) {
        if (!this.supported()) return false;
        if (!this.loaded) return null;
        return !!this.find(tag);
    },

    /** Speak once. Resolves true when it finished, false if it could not speak. */
    say(text, tag) {
        return new Promise((resolve) => {
            if (!this.supported() || this.hasVoice(tag) === false) {
                resolve(false);
                return;
            }
            try {
                window.speechSynthesis.cancel();
                const u = new SpeechSynthesisUtterance(text);
                u.lang = tag;
                const voice = this.find(tag);
                if (voice) u.voice = voice;
                u.rate = this.rate;
                u.volume = 1;
                let done = false;
                const finish = (ok) => {
                    if (done) return;
                    done = true;
                    clearTimeout(guard);
                    resolve(ok);
                };
                // Some Android builds never fire 'end'; don't let a loop stall on that.
                const guard = setTimeout(() => finish(true), Math.max(5000, text.length * 180));
                u.onend = () => finish(true);
                u.onerror = (e) => finish(e && (e.error === 'interrupted' || e.error === 'canceled') ? true : false);
                window.speechSynthesis.speak(u);
            } catch (e) {
                resolve(false);
            }
        });
    },

    /** Repeat a sentence with a pause between, until stopLoop(). Calls onFail if speech does not work. */
    startLoop(text, tag, gapMs, onFail) {
        this.stopLoop();
        this.looping = true;
        const round = async () => {
            if (!this.looping) return;
            const ok = await this.say(text, tag);
            if (!this.looping) return;
            if (!ok) {
                this.looping = false;
                if (onFail) onFail();
                return;
            }
            this.loopTimer = setTimeout(round, gapMs);
        };
        round();
    },

    stopLoop() {
        this.looping = false;
        if (this.loopTimer) clearTimeout(this.loopTimer);
        this.loopTimer = null;
        if (this.supported()) window.speechSynthesis.cancel();
    }
};

window.Voice = Voice;
