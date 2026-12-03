/**
 * Patient screen languages: every language has every line, placeholders
 * match English, and the Tamil spoken prompts say what the family asked for.
 *
 * Run: node --test test/i18n.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ctx = vm.createContext({});
vm.runInContext('globalThis.window = globalThis;', ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'i18n.js'), 'utf8'), ctx);
const I18N = vm.runInContext('I18N', ctx);

const placeholders = s => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();
const requiredKeys = Object.keys(I18N.strings.en).filter(k => !k.endsWith('_one'));

test('every listed language has a full set of lines', () => {
    for (const { code } of I18N.languages) {
        const dict = I18N.strings[code];
        assert.ok(dict, `${code} has strings`);
        const missing = requiredKeys.filter(k => dict[k] === undefined);
        assert.deepEqual(missing, [], `${code} is missing ${missing.join(', ')}`);
    }
});

test('placeholders in each line match English', () => {
    for (const [code, dict] of Object.entries(I18N.strings)) {
        for (const key of requiredKeys) {
            assert.deepEqual(placeholders(dict[key]), placeholders(I18N.strings.en[key]), `${code}.${key}`);
        }
    }
});

test('Tamil spoken prompts use the family\'s wording', () => {
    const say = (key, vars) => I18N.t(key, vars, 'ta');
    assert.match(say('say_wrong', { n: 1 }), /இப்போ சாப்பிட வேண்டாம்/);
    assert.match(
        say('say_correct', { n: 1, dose: I18N.dose({ dose: '1 tablet' }, 'ta') }),
        /இப்பொழுது ஒரு மாத்திரை சாப்பிடுங்கள்/
    );
    assert.match(
        say('say_correct', { n: 2, dose: I18N.dose({ dose: '2 tablets' }, 'ta') }),
        /இப்போ 2 மாத்திரைகள் சாப்பிட வேண்டும்/
    );
    assert.match(say('say_taken'), /நீங்கள் மாத்திரை சாப்பிட்டு விட்டீர்கள்/);
});

test('doses: tablet counts are translated, other doses are kept as written', () => {
    assert.equal(I18N.dose({ dose: '1 tablet' }, 'en'), '1 tablet');
    assert.equal(I18N.dose({ dose: '2 tablets' }, 'hi'), '2 गोलियाँ');
    assert.equal(I18N.dose({ dose: '3' }, 'te'), '3 మాత్రలు');
    assert.equal(I18N.dose({ dose: '5 ml syrup' }, 'ta'), '5 ml syrup');
    assert.equal(I18N.tabletCount('2 Tabs'), 2);
    assert.equal(I18N.tabletCount('half tablet'), null);
});

test('unknown key or language falls back to English', () => {
    assert.equal(I18N.t('start', {}, 'xx'), 'START');
    assert.equal(I18N.t('remaining', { n: 1 }, 'bn'), 'আরও 1টি ওষুধ বাকি');
});
