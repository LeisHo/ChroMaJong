// ChroMaJong's own dev panel settings (template step 3/4). Loaded BEFORE dev-panel.js; the template calls
// window.chromaDevSetup() from inside ensureDevPanelBuilt(), after its built-in groups exist.
//
// Groups:
//   App Look    (our own group, separate from the built-in UI group) - Colors, Sizes and Text types for the app
//   Game Setup  the default value of every game setting in the lobby, each with a "Lock" checkbox:
//               locked = players always get the dev default and cannot change it
//
// The app reads these values through window.chromaDev (src/devpanel/devSettings.ts), so the same saved
// values also reach players who never open the dev panel (the saved copy is fetched from GitHub).
(function () {
    // Every registered control id this file owns, with its type, so values can be pushed to the app.
    var OWNED = {};

    function setValue(id, v) {
        if (window.chromaDev) window.chromaDev.set(id, v);
    }
    function readControl(id) {
        var el = document.getElementById(id);
        if (!el) return undefined;
        if (el.type === 'checkbox') return el.checked;
        if (el.type === 'range' || el.type === 'number') return parseFloat(el.value);
        return el.value;
    }
    function pushAll() {
        Object.keys(OWNED).forEach(function (id) {
            var v = readControl(id);
            if (v !== undefined) setValue(id, v);
        });
    }

    function addSubgroup(parentContent, name) {
        var sec = createDevGroupElement(name, 'desktop');
        parentContent.appendChild(sec);
        return sec.querySelector(':scope > .dev-section-content');
    }
    function addControls(ctrls, target, arrayName) {
        ctrls.forEach(function (ctrl) {
            ctrl.tab = 'desktop';
            OWNED[ctrl.id] = ctrl.type;
            var row = buildUniformControlRow(ctrl);
            if (ctrl.type === 'select') row.querySelector('select').value = ctrl.value;
            else if (ctrl.type === 'checkbox') row.querySelector('input').checked = !!ctrl.value;
            target.appendChild(row);
        });
        registerDevControlArray(arrayName, ctrls);
    }

    // ---------------- Game Setup ----------------
    // key, label, type, default, extra. Defaults match the lobby's own built-in defaults.
    var GAME = {
        Table: [
            { key: 'PlayerCount', label: 'Table size:', type: 'slider', value: 4, min: 2, max: 6, step: 1 },
            { key: 'BotFill', label: 'Bots at start (solo):', type: 'slider', value: 0, min: 0, max: 5, step: 1 },
        ],
        Rules: [
            { key: 'MinWinPoints', label: 'Minimum points to win:', type: 'slider', value: 4, min: 0, max: 36, step: 1 },
            { key: 'SpecialCopies', label: 'Copies of each special:', type: 'slider', value: 4, min: 1, max: 8, step: 1, show: false },
            { key: 'AllDifferentNextOnly', label: 'All-different: next player only', type: 'checkbox', value: true },
            { key: 'AllDifferentPoints', label: 'All-different counts points', type: 'checkbox', value: false },
        ],
        Clock: [
            { key: 'ClockEnabled', label: 'Turn clock on', type: 'checkbox', value: true },
            { key: 'TurnSeconds', label: 'Turn limit (s):', type: 'slider', value: 20, min: 1, max: 120, step: 1 },
            { key: 'DrawSeconds', label: 'Draw limit (s):', type: 'slider', value: 10, min: 1, max: 60, step: 1 },
            { key: 'ClaimSeconds', label: 'Claim time (s):', type: 'slider', value: 15, min: 1, max: 60, step: 1 },
            { key: 'PauseMs', label: 'Discard pause (ms):', type: 'slider', value: 1500, min: 0, max: 5000, step: 100 },
        ],
        Display: [
            { key: 'ShowGuide', label: 'Show rules guide', type: 'checkbox', value: true },
            { key: 'CenterDiscardPool', label: 'Discards in the center', type: 'checkbox', value: true },
            { key: 'CenterSorted', label: 'Center discards sorted', type: 'checkbox', value: false },
        ],
        Hints: [
            { key: 'Hints', label: 'Hints (master)', type: 'checkbox', value: true },
            { key: 'ColorCodeDiscards', label: 'Color-code discards by player', type: 'checkbox', value: true },
            { key: 'HandCheck', label: 'Hand check: can I still win?', type: 'checkbox', value: false },
            { key: 'SetLabels', label: 'Label my exposed sets', type: 'checkbox', value: false },
            { key: 'OppSetLabels', label: 'Label opponents\' sets', type: 'checkbox', value: false },
        ],
    };
    var PREFIX = { slider: 'sliderGs', select: 'selectGs', checkbox: 'chkGs' };

    // Decks saved in the Set Sketcher (this browser): the "Main deck" setting picks the one the main game uses for everyone.
    // The default main deck is the one that was called Pair copy (now renamed, e.g. Cantonese): found by its id, or by the old name.
    var DEFAULT_DECK_ID = 'deck_a0y4kyxufza';
    function isDefaultDeck(x) { return x.id === DEFAULT_DECK_ID || String(x.name).trim().toLowerCase() === 'pair copy'; }
    function deckOptions() {
        var opts = [{ value: '', text: 'Pair copy (default)' }];
        try {
            var st = JSON.parse(localStorage.getItem('mauvejaune.sketcher.variants.v1') || '{}');
            var dd = (st.variants || []).filter(isDefaultDeck)[0];
            if (dd) opts[0].text = dd.name + ' (default)';
            (st.variants || []).forEach(function (v) { opts.push({ value: v.id, text: v.name }); });
        } catch (e) { /* ignore */ }
        return opts;
    }

    // The deck the main game uses, for everyone: the "Main deck" choice (else the deck named Pair copy), copied into the
    // saved settings (extra.mainDeck) so players whose browser has no sketcher decks load it from GitHub.
    function currentMainDeck() {
        try {
            var st = JSON.parse(localStorage.getItem('mauvejaune.sketcher.variants.v1') || '{}');
            var list = st.variants || [];
            var sel = document.getElementById('selectGsMainDeck');
            var id = sel ? sel.value : '';
            var v = (id && list.filter(function (x) { return x.id === id; })[0]) ||
                list.filter(isDefaultDeck)[0];
            if (!v) return null;
            var ex = null;
            try { ex = window.chromaMainDeckExamples ? window.chromaMainDeckExamples() : null; } catch (e) { /* none */ }
            // The user's own descriptions are private notes: they never go into the deck players load.
            var ws = v.workspace;
            try { ws = JSON.parse(JSON.stringify(ws, function (k, val) { return k === 'userDescription' ? undefined : val; })); } catch (e2) { /* keep as is */ }
            var deckOut = { id: v.id, name: v.name, workspace: ws };
            if (ex) deckOut.examples = ex;
            return deckOut;
        } catch (e) { return null; }
    }

    function injectShowDotStyle() {
        if (document.getElementById('chroma-show-dot-css')) return;
        var st = document.createElement('style');
        st.id = 'chroma-show-dot-css';
        st.textContent = '.chroma-show-dot{appearance:none;-webkit-appearance:none;width:14px;height:14px;border-radius:50%;border:2px solid #C48A3F;background:transparent;margin:0 4px;flex:0 0 auto;cursor:pointer}' +
            '.chroma-show-dot:checked{background:#C48A3F;box-shadow:inset 0 0 0 2px #1C1C1C}';
        document.head.appendChild(st);
    }

    function buildGameSetup() {
        injectShowDotStyle();
        devSaveCaptureExtra = function () {
            var out = {}, d = currentMainDeck();
            if (d) out.mainDeck = d;
            // The deck's visuals (tile looks and styles live apart from the deck in this browser) travel with it.
            var vis = {};
            ['mauvejaune.tilestyles.v1', 'mauvejaune.tilelook.v1', 'chromajong.tileStyle'].forEach(function (k) {
                var v = localStorage.getItem(k);
                if (v !== null) vis[k] = v;
            });
            if (Object.keys(vis).length) out.visuals = vis;
            return out;
        };
        GAME.Rules = GAME.Rules.filter(function (g) { return g.key !== 'MainDeck'; });
        GAME.Rules.unshift({ key: 'MainDeck', label: 'Main deck:', type: 'select', value: '', options: deckOptions() });
        var sec = createDevGroupElement('Game Setup', 'desktop');
        document.getElementById('desktopTabContent').appendChild(sec);
        var root = sec.querySelector(':scope > .dev-section-content');
        Object.keys(GAME).forEach(function (sub) {
            var content = addSubgroup(root, sub);
            var ctrls = [];
            GAME[sub].forEach(function (g) {
                var c = { id: PREFIX[g.type] + g.key, type: g.type, label: g.label, value: g.value };
                if (g.type === 'slider') { c.min = g.min; c.max = g.max; c.step = g.step; }
                if (g.type === 'select') c.options = g.options;
                ctrls.push(c);
                ctrls.push({ id: 'chkGsLock' + g.key, type: 'checkbox', label: 'Lock', value: false });
                ctrls.push({ id: 'chkGsShow' + g.key, type: 'checkbox', label: 'Show to players', value: false });
            });
            addControls(ctrls, content, 'GAME_SETUP_' + sub.toUpperCase());
            // The lock checkbox goes to the left of its setting's title (no row of its own).
            GAME[sub].forEach(function (g) {
                var lock = document.getElementById('chkGsLock' + g.key);
                var main = document.getElementById(PREFIX[g.type] + g.key);
                if (!lock || !main) return;
                var lockRow = lock.closest('.dev-row');
                var row = main.closest('.dev-row');
                if (!row || row === lockRow) return;
                lock.title = 'Lock: players cannot change this setting';
                lock.style.marginRight = '6px';
                lock.style.flex = '0 0 auto';
                row.insertBefore(lock, row.firstChild);
                if (lockRow) lockRow.remove();
            });
            // The "Show to players" circle goes right after its setting's label.
            GAME[sub].forEach(function (g) {
                var show = document.getElementById('chkGsShow' + g.key);
                var main = document.getElementById(PREFIX[g.type] + g.key);
                if (!show || !main) return;
                var showRow = show.closest('.dev-row');
                var row = main.closest('.dev-row');
                if (!row || row === showRow) return;
                show.title = 'Show to players: unchecked = hidden from the startup page (the value here applies)';
                show.className = (show.className ? show.className + ' ' : '') + 'chroma-show-dot';
                var label = row.querySelector('.dev-label') || row.firstElementChild;
                if (label && label.parentNode) label.parentNode.insertBefore(show, label.nextSibling); else row.appendChild(show);
                if (showRow) showRow.remove();
            });
        });

        // ---- Sounds: one checkbox per sound effect (ids chkSnd + key; keep in step with src/devpanel/soundSettings.ts) ----
        var SOUNDS = [
            ['Win', 'You win'], ['OtherWin', 'Someone else wins'], ['OtherWinMyDiscard', 'Someone else wins on your discard'],
            ['Claim', 'Someone claims a discard'], ['ClaimSet', 'Someone claims a discard to make a triple or quad'],
            ['MyTileClaimed', 'Someone claims your discard'], ['MyTileClaimedSet', 'Someone claims your discard to make a triple or quad'],
            ['Countdown', 'Countdown warning (last 5 seconds)'], ['AllSpecials', 'Any player makes the triples of all specials'],
            ['Clover', 'Any player makes a triple or quad of clovers'], ['RoundStart', 'Round start (tile shuffle)'],
            ['Draw', 'Drawing a tile'], ['Discard', 'Discarding a tile'], ['ClaimChance', 'You can claim the discard'],
            ['TileHandle', 'Selecting and rearranging your tiles'],
            ['DiceRoll', 'Identity dice rolling']
        ];
        var sndSec = createDevGroupElement('Sounds', 'desktop');
        document.getElementById('desktopTabContent').appendChild(sndSec);
        // Volumes: a master slider on top, then each sound's checkbox with its own slider (100 = normal loudness, up to 300).
        // Changes apply to the next sound played. The dice volume lives in Identity & Dealer (sliderIdSoundVol), so the dice have no slider here.
        var sndCtrls = [{ id: 'sliderSndMaster', type: 'slider', label: 'Master volume (%):', value: 100, min: 0, max: 300, step: 1 }];
        SOUNDS.forEach(function (s) {
            sndCtrls.push({ id: 'chkSnd' + s[0], type: 'checkbox', label: s[1], value: true });
            if (s[0] !== 'DiceRoll') sndCtrls.push({ id: 'sliderSnd' + s[0], type: 'slider', label: s[1] + ' \u2013 volume (%):', value: 100, min: 0, max: 300, step: 1 });
        });
        addControls(sndCtrls, sndSec.querySelector(':scope > .dev-section-content'), 'SOUNDS');

        // ---- Identity & Dealer (public/devpanel/chroma-identity-panel.js builds it with these helpers) ----
        if (window.chromaIdentityPanel) window.chromaIdentityPanel({ createDevGroupElement: createDevGroupElement, addSubgroup: addSubgroup, addControls: addControls });
    }

    // ---------------- UI ----------------

    // ---- Text types: each gets its own font, size, weight and letter spacing (applied by src/devpanel/devSettings.ts) ----
    // Families: the "Apply to all similar" button next to a font copies it to every type of the same family.
    var TEXT_TYPES = [
        { group: 'Game Title', key: 'GameTitle', family: 'title' },
        // Subgroup names must be unique across the whole panel: the panel saves its layout by group name, so three
        // groups all called "Sub title" got merged into one on reload (2026-12-18). label = the short name shown elsewhere.
        { group: 'Page header', key: 'PageHeader', family: 'page', subs: [
            { group: 'Page sub title', label: 'Sub title', key: 'PageSub' }, { group: 'Page tertiary title', label: 'Tertiary title', key: 'PageTertiary' }, { group: 'Page other text', label: 'Other text', key: 'PageOther' } ] },
        { group: 'Sub header', key: 'SubHeader', family: 'sub', subs: [
            { group: 'Sub header sub title', label: 'Sub title', key: 'SubSub' }, { group: 'Sub header tertiary title', label: 'Tertiary title', key: 'SubTertiary' }, { group: 'Sub header other text', label: 'Other text', key: 'SubOther' } ] },
        { group: 'Sub sub header', key: 'SubSubHeader', family: 'ssh', subs: [
            { group: 'Sub sub header sub title', label: 'Sub title', key: 'SubSubSub' }, { group: 'Sub sub header tertiary title', label: 'Tertiary title', key: 'SubSubTertiary' }, { group: 'Sub sub header other text', label: 'Other text', key: 'SubSubOther' } ] },
        { group: 'Body text', key: 'Body', family: 'body' },
        { group: 'Buttons', key: 'Buttons', family: 'buttons' },
        { group: 'Labels', key: 'Labels', family: 'labels' },
        { group: 'Small print', key: 'SmallPrint', family: 'small' },
    ];
    var FONT_LIST = ['Inter', 'Fraunces', 'Arial', 'Helvetica', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Times New Roman',
        'Georgia', 'Garamond', 'Courier New', 'Lucida Console', 'Impact', 'Comic Sans MS', 'Palatino', 'Segoe UI',
        'Calibri', 'Cambria', 'Century Gothic', 'Rockwell', 'Consolas'];
    var FONT_OPTS = [{ value: '', text: 'As designed' }].concat(FONT_LIST.map(function (f) { return { value: f, text: f }; }));

    var TEXT_ROOT = null;          // the Text subgroup's content
    var FAMILY_CONTENT = {};       // top text type key -> its subgroup content (new classes can go under it)
    var SEC_CONTENT = {};          // every text type key -> its own subgroup content
    var PARENT_CONTENT = {};       // every text type key -> the content its subgroup belongs in
    function typeControls(t) {
            return [
                { id: 'selectUiFont' + t.key, type: 'select', label: 'Font:', value: '', options: FONT_OPTS },
                { id: 'sliderUiSize' + t.key, type: 'slider', label: 'Size (px, 0 = as designed):', value: 0, min: 0, max: 96, step: 1 },
                { id: 'sliderUiWeight' + t.key, type: 'slider', label: 'Weight (0 = as designed):', value: 0, min: 0, max: 900, step: 100 },
                { id: 'sliderUiSpacing' + t.key, type: 'slider', label: 'Letter spacing (px, -2 = as designed):', value: -2, min: -2, max: 12, step: 0.1 },
                { id: 'chkUiItalic' + t.key, type: 'checkbox', label: 'Italic', value: false },
                { id: 'chkUiCaps' + t.key, type: 'checkbox', label: 'Capitalize (First Letters)', value: false },
                { id: 'chkUiUpper' + t.key, type: 'checkbox', label: 'ALL CAPS', value: false },
                { id: 'chkUiLower' + t.key, type: 'checkbox', label: 'Lower case', value: false },
            ];
    }
    // The three case checkboxes of a text type are mutually exclusive: turning one on turns the others off.
    function exclusiveCase(key) {
        var ids = ['chkUiCaps' + key, 'chkUiUpper' + key, 'chkUiLower' + key];
        ids.forEach(function (id) {
            var el = document.getElementById(id);
            if (!el || el.dataset.caseExcl) return;
            el.dataset.caseExcl = '1';
            el.addEventListener('change', function () {
                if (!el.checked) return;
                ids.forEach(function (o) {
                    var other = document.getElementById(o);
                    if (other && other !== el && other.checked) {
                        other.checked = false;
                        other.dispatchEvent(new Event('change', { bubbles: true }));
                    }
                });
            });
        });
    }
    function buildTextTypes(uiContent) {
        var textContent = addSubgroup(uiContent, 'Text');
        TEXT_ROOT = textContent;
        // The family's members, for the Apply button.
        function familyKeys(top) { return [top.key].concat((top.subs || []).map(function (x) { return x.key; })); }
        function addApplyButton(ctrlId, keys) {
            var sel = document.getElementById(ctrlId);
            if (!sel || keys.length < 2) return;
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'dev-action-button';
            btn.textContent = 'Apply to all';
            btn.title = 'Use this font for every text type in this group (' + keys.length + ' types)';
            btn.style.marginLeft = '6px';
            btn.addEventListener('click', function () {
                keys.forEach(function (k) {
                    var el = document.getElementById('selectUiFont' + k);
                    if (!el) return;
                    el.value = sel.value;
                    el.dispatchEvent(new Event('change', { bubbles: true }));
                });
            });
            sel.closest('.dev-row').appendChild(btn);
        }
        TEXT_TYPES.forEach(function (top) {
            var content = addSubgroup(textContent, top.group);
            FAMILY_CONTENT[top.key] = content;
            SEC_CONTENT[top.key] = content;
            PARENT_CONTENT[top.key] = textContent;
            addControls(typeControls(top), content, 'UI_TEXT_' + top.key.toUpperCase());
            exclusiveCase(top.key);
            addApplyButton('selectUiFont' + top.key, familyKeys(top));
            (top.subs || []).forEach(function (sub) {
                var sc = addSubgroup(content, sub.group);
                SEC_CONTENT[sub.key] = sc;
                PARENT_CONTENT[sub.key] = content;
                addControls(typeControls(sub), sc, 'UI_TEXT_' + sub.key.toUpperCase());
                exclusiveCase(sub.key);
                addApplyButton('selectUiFont' + sub.key, familyKeys(top));
            });
        });
    }

    // ---- Text family editor: click any text on the page to see its text class, change it, or make a new class ----
    // State (saved with the panel's Save, in "extra"): assign = element path -> class key; custom = classes added here.
    var TXC = { assign: {}, custom: [] };
    var CUSTOM_SECTIONS = {};      // custom class key -> its subgroup element
    var DEV_UI_SEL = '#dev-panel-host, .dev-hotkey-modal, .dev-undock-panel, [data-no-apptext], [data-sketcher-fab]';
    function app() { return window.chromaDev || {}; }
    function pushTxc() { if (app().setTextClasses) app().setTextClasses(JSON.parse(JSON.stringify(TXC))); }
    function classList() {
        var out = [];
        TEXT_TYPES.forEach(function (top) {
            out.push({ key: top.key, name: top.group });
            (top.subs || []).forEach(function (sub) { out.push({ key: sub.key, name: top.group + ' / ' + (sub.label || sub.group) }); });
        });
        TXC.custom.forEach(function (c) {
            var parent = TEXT_TYPES.filter(function (t) { return t.key === c.parent; })[0];
            out.push({ key: c.key, name: (parent ? parent.group + ' / ' : '') + c.name });
        });
        return out;
    }
    function className(key) {
        var c = classList().filter(function (x) { return x.key === key; })[0];
        return c ? c.name : key;
    }
    function buildCustomClass(c) {
        if (CUSTOM_SECTIONS[c.key] || !TEXT_ROOT) return;
        var where = FAMILY_CONTENT[c.parent] || TEXT_ROOT;
        var content = addSubgroup(where, c.name);
        CUSTOM_SECTIONS[c.key] = content.closest('.dev-section');
        SEC_CONTENT[c.key] = content;
        PARENT_CONTENT[c.key] = where;
        addControls(typeControls(c), content, 'UI_TEXT_' + c.key.toUpperCase());
        exclusiveCase(c.key);
    }
    // Load a saved state: build any new custom classes (with their saved values), drop ones no longer there.
    function loadTxc(tc, applySaved) {
        if (!tc || typeof tc !== 'object') return;
        TXC = { assign: Object.assign({}, tc.assign || {}), custom: (tc.custom || []).slice() };
        var keep = {};
        TXC.custom.forEach(function (c) { keep[c.key] = 1; });
        Object.keys(CUSTOM_SECTIONS).forEach(function (k) {
            if (!keep[k]) { CUSTOM_SECTIONS[k].remove(); delete CUSTOM_SECTIONS[k]; delete SEC_CONTENT[k]; delete PARENT_CONTENT[k]; }
        });
        var fresh = TXC.custom.filter(function (c) { return !CUSTOM_SECTIONS[c.key]; });
        fresh.forEach(buildCustomClass);
        if (applySaved && fresh.length) {
            var saved = {};
            try { saved = (JSON.parse(localStorage.getItem('chromajong.devpanel.v1') || '{}').controls) || {}; } catch (e) { /* none */ }
            fresh.forEach(function (c) {
                typeControls(c).forEach(function (ctrl) {
                    var el = document.getElementById(ctrl.id);
                    if (!el || saved[ctrl.id] === undefined) return;
                    if (el.type === 'checkbox') el.checked = !!saved[ctrl.id]; else el.value = saved[ctrl.id];
                    el.dispatchEvent(new Event(el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input', { bubbles: true }));
                });
            });
        }
        pushTxc();
        if (EDITOR.selected) showBox(EDITOR.selected);
    }

    var EDITOR = { on: false, selected: null, hoverBox: null, selBox: null, box: null, btn: null };
    function isDevUi(el) { return !!(el && el.closest && el.closest(DEV_UI_SEL + ', .dev-txe-outline')); }
    function outline(kind) {
        var d = document.createElement('div');
        d.className = 'dev-txe-outline dev-txe-' + kind;
        document.getElementById('dev-panel-host').appendChild(d);
        return d;
    }
    function placeOutline(d, el) {
        if (!el) { d.style.display = 'none'; return; }
        var r = el.getBoundingClientRect();
        d.style.display = 'block';
        d.style.left = (r.left - 2) + 'px'; d.style.top = (r.top - 2) + 'px';
        d.style.width = (r.width + 4) + 'px'; d.style.height = (r.height + 4) + 'px';
    }
    function snippet(el) {
        var t = (el.textContent || '').replace(/\s+/g, ' ').trim();
        return t.length > 60 ? t.slice(0, 57) + '...' : (t || '(no text)');
    }
    function h(tag, cls, text) {
        var e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text !== undefined) e.textContent = text;
        return e;
    }
    function showBox(el) {
        var box = EDITOR.box;
        box.innerHTML = '';
        box.style.display = 'block';
        var info = app().textClassOf ? app().textClassOf(el) : { key: '', how: 'none' };
        var path = app().pathOf ? app().pathOf(el) : '';
        box.appendChild(h('div', 'dev-txe-title', 'Text family'));
        box.appendChild(h('div', 'dev-txe-text', '"' + snippet(el) + '"'));
        var cls = h('div', 'dev-txe-class');
        var how = info.how === 'assigned' ? ' (set here)' : info.how === 'inherited' ? ' (from the text around it)' : info.how === 'auto' ? ' (as designed)' : '';
        cls.textContent = 'Class: ' + (info.key ? className(info.key) + how : 'none');
        box.appendChild(cls);

        var row = h('div', 'dev-txe-row');
        row.appendChild(h('span', 'dev-txe-label', 'Change to:'));
        var sel = h('select', 'dev-txe-select');
        var auto = h('option', '', 'As designed');
        auto.value = '';
        sel.appendChild(auto);
        classList().forEach(function (c) {
            var o = h('option', '', c.name);
            o.value = c.key;
            sel.appendChild(o);
        });
        sel.value = TXC.assign[path] || '';
        sel.addEventListener('change', function () {
            if (sel.value) TXC.assign[path] = sel.value; else delete TXC.assign[path];
            pushTxc();
            setTimeout(function () { if (EDITOR.selected === el) showBox(el); }, 50);
        });
        row.appendChild(sel);
        box.appendChild(row);

        var newBtn = h('button', 'dev-action-button', '+ New class');
        newBtn.type = 'button';
        var form = h('div', 'dev-txe-new');
        form.style.display = 'none';
        var name = h('input', 'dev-txe-input');
        name.type = 'text';
        name.placeholder = 'Class name';
        var under = h('select', 'dev-txe-select');
        var top = h('option', '', 'Text (own group)');
        top.value = '';
        under.appendChild(top);
        TEXT_TYPES.filter(function (t) { return t.subs; }).forEach(function (t) {
            var o = h('option', '', 'Under ' + t.group);
            o.value = t.key;
            under.appendChild(o);
        });
        var make = h('button', 'dev-action-button', 'Create');
        make.type = 'button';
        make.addEventListener('click', function () {
            var nm = name.value.trim();
            if (!nm) { name.focus(); return; }
            var base = 'C' + nm.replace(/[^A-Za-z0-9]/g, '').slice(0, 24);
            if (base === 'C') base = 'CText';
            var key = base, n = 2;
            var taken = function (k) { return classList().some(function (c) { return c.key === k; }); };
            while (taken(key)) key = base + (n++);
            var c = { key: key, name: nm, parent: under.value };
            TXC.custom.push(c);
            buildCustomClass(c);
            TXC.assign[path] = key;
            pushTxc();
            setTimeout(function () { showBox(el); }, 50);
        });
        name.addEventListener('keydown', function (e) { if (e.key === 'Enter') make.click(); e.stopPropagation(); });
        form.appendChild(name); form.appendChild(under); form.appendChild(make);
        newBtn.addEventListener('click', function () { form.style.display = form.style.display === 'none' ? 'flex' : 'none'; if (form.style.display !== 'none') name.focus(); });
        box.appendChild(newBtn);
        box.appendChild(form);

        // Sit next to the picked text, inside the window.
        var r = el.getBoundingClientRect();
        var bw = box.offsetWidth, bh = box.offsetHeight;
        var left = Math.min(Math.max(8, r.left), window.innerWidth - bw - 8);
        var topPx = r.bottom + 8 + bh < window.innerHeight ? r.bottom + 8 : Math.max(8, r.top - bh - 8);
        box.style.left = left + 'px';
        box.style.top = topPx + 'px';
    }
    function onOver(e) {
        if (!EDITOR.on) return;
        var t = e.target;
        placeOutline(EDITOR.hoverBox, isDevUi(t) ? null : t);
    }
    function swallow(e) {
        if (!EDITOR.on || isDevUi(e.target)) return;
        e.preventDefault();
        e.stopPropagation();
    }
    function onPick(e) {
        if (!EDITOR.on || isDevUi(e.target)) return;
        e.preventDefault();
        e.stopPropagation();
        EDITOR.selected = e.target;
        placeOutline(EDITOR.selBox, e.target);
        showBox(e.target);
    }
    function onKey(e) {
        if (EDITOR.on && e.key === 'Escape') setEditor(false);
    }
    function follow() {
        if (!EDITOR.on) return;
        if (EDITOR.selected && !EDITOR.selected.isConnected) { EDITOR.selected = null; EDITOR.box.style.display = 'none'; }
        placeOutline(EDITOR.selBox, EDITOR.selected);
        requestAnimationFrame(follow);
    }
    function textEditButton() { return document.getElementById('devTextEditModeBtn'); }
    function setEditor(on) {
        // Only one click tool at a time: the text family editor and the panel's text edit (in-app text editing).
        var teb = textEditButton();
        if (on && teb && teb.classList.contains('active')) teb.click();
        EDITOR.on = on;
        if (!EDITOR.box) {
            EDITOR.hoverBox = outline('hover');
            EDITOR.selBox = outline('selected');
            EDITOR.box = h('div', 'dev-txe-box');
            EDITOR.box.style.display = 'none';
            document.getElementById('dev-panel-host').appendChild(EDITOR.box);
            document.addEventListener('pointerover', onOver, true);
            ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'touchstart'].forEach(function (t) { document.addEventListener(t, swallow, true); });
            document.addEventListener('click', onPick, true);
            document.addEventListener('keydown', onKey, true);
        }
        document.documentElement.classList.toggle('dev-txe-on', on);
        if (EDITOR.btn) EDITOR.btn.textContent = 'Text family editor: ' + (on ? 'ON' : 'OFF');
        if (on) { requestAnimationFrame(follow); return; }
        EDITOR.selected = null;
        placeOutline(EDITOR.hoverBox, null);
        placeOutline(EDITOR.selBox, null);
        EDITOR.box.style.display = 'none';
    }
    function buildEditorToggle(uiContent) {
        var row = h('div', 'dev-row');
        var btn = h('button', 'dev-action-button', 'Text family editor: OFF');
        btn.type = 'button';
        btn.id = 'btnUiTextFamilyEditor';
        btn.title = 'Click any text on the page to see its text class, change it, or make a new class (Esc to stop)';
        btn.addEventListener('click', function () { setEditor(!EDITOR.on); });
        EDITOR.btn = btn;
        EDITOR.row = row;
        row.appendChild(btn);
        uiContent.insertBefore(row, uiContent.firstChild);
        var teb = textEditButton();
        if (teb) new MutationObserver(function () { if (EDITOR.on && teb.classList.contains('active')) setEditor(false); }).observe(teb, { attributes: true, attributeFilter: ['class'] });
    }

    // The panel's layout restore (saved group order) can put text type rows into the wrong group (it matches groups by
    // name) and re-creates groups that no longer exist, like the old empty "Font" group. Put every text type's rows
    // back in its own group and drop the empty leftovers. Cheap when nothing is out of place, so it also runs on a timer.
    function repairText() {
        if (!TEXT_ROOT) return;
        Object.keys(SEC_CONTENT).forEach(function (key) {
            var content = SEC_CONTENT[key];
            var sec = content.closest('.dev-section');
            var parent = PARENT_CONTENT[key];
            if (parent && sec && sec.parentElement !== parent) parent.appendChild(sec);
            var rows = typeControls({ key: key }).map(function (c) {
                var el = document.getElementById(c.id);
                return el ? el.closest('.dev-row') : null;
            }).filter(Boolean);
            if (rows.every(function (r) { return r.parentElement === content; })) return;
            var firstSub = content.querySelector(':scope > .dev-section');
            rows.forEach(function (r) { content.insertBefore(r, firstSub); });
        });
        if (EDITOR.row && TEXT_ROOT.firstChild !== EDITOR.row) TEXT_ROOT.insertBefore(EDITOR.row, TEXT_ROOT.firstChild);
        var known = [];
        Object.keys(SEC_CONTENT).forEach(function (k) { known.push(SEC_CONTENT[k].closest('.dev-section')); });
        TEXT_ROOT.querySelectorAll('.dev-section').forEach(function (sec) {
            if (known.indexOf(sec) < 0 && !sec.querySelector('.dev-row')) sec.remove();
        });
        document.querySelectorAll('.dev-section > .dev-section-title[data-sid="Font"]').forEach(function (t) {
            var sec = t.closest('.dev-section');
            if (sec && !sec.querySelector('.dev-row')) sec.remove();
        });
    }

    // Where each Sizes slider belongs. Saved panel layouts from before the regroup would put them back in the old place:
    // the first time such a layout is applied they are moved here, and a Save marks the layout as done (chromaSizesV).
    var SIZES_CONTENT = {}, SIZES_GROUP_OF = null, SIZES_V = 2;
    window.chromaDevPanelHooks = {
        orderMark: { chromaSizesV: SIZES_V },
        afterOrder: function (order) {
            if (!order || order.chromaSizesV === SIZES_V || !SIZES_GROUP_OF) return;
            Object.keys(SIZES_GROUP_OF).forEach(function (id) {
                var el = document.getElementById(id), row = el && el.closest('.dev-row'), to = SIZES_CONTENT[SIZES_GROUP_OF[id]];
                if (row && to && row.parentNode !== to) to.appendChild(row);
            });
        },
    };
    function buildUi() {
        // The built-in "UI" group is the dev panel's own and stays as the template has it. The app's own look
        // (colors, sizes, text types) is a separate group of its own.
        var appSec = createDevGroupElement('App Look', 'desktop');
        document.getElementById('desktopTabContent').appendChild(appSec);
        var uiContent = appSec.querySelector(':scope > .dev-section-content');
        addControls([
            { id: 'colorUiBackground', type: 'color', label: 'Page background:', value: '#0C2A1D' },
            { id: 'colorUiPanel', type: 'color', label: 'Panels:', value: '#12392A' },
            { id: 'colorUiPanelAlt', type: 'color', label: 'Panels, lighter:', value: '#14402F' },
            { id: 'colorUiAccent', type: 'color', label: 'Accent (gold):', value: '#C48A3F' },
            { id: 'colorUiHighlight', type: 'color', label: 'Highlight (amber):', value: '#E6A735' },
            { id: 'colorUiText', type: 'color', label: 'Text:', value: '#F5F0E1' },
            { id: 'colorUiTextSoft', type: 'color', label: 'Text, soft:', value: '#BCD6C6' },
            { id: 'colorUiMuted', type: 'color', label: 'Text, muted:', value: '#8DB8A2' },
            { id: 'colorUiDanger', type: 'color', label: 'Buttons / danger (red):', value: '#C82828' },
        ], addSubgroup(uiContent, 'Colors'), 'UI_COLORS');
        // Grouped by the part of the app they change (Leis, 12-22). Setting keys, values and defaults are unchanged.
        var sizesContent = addSubgroup(uiContent, 'Sizes');
        SIZES_CONTENT = {};
        SIZES_GROUP_OF = SIZES_GROUP_OF || {};
        addControls([
            { id: 'sliderUiScale', type: 'slider', label: 'UI size (%):', value: 100, min: 60, max: 160, step: 1 },
            { id: 'sliderUiRadius', type: 'slider', label: 'Corner roundness (%):', value: 100, min: 0, max: 250, step: 5 },
        ], SIZES_CONTENT['General'] = addSubgroup(sizesContent, 'General'), 'UI_SIZES_0');
        ['sliderUiScale', 'sliderUiRadius'].forEach(function (i) { SIZES_GROUP_OF[i] = 'General'; });
        addControls([
            { id: 'sliderUiTileDeckPanelB', type: 'slider', label: 'Hand displays (hand types and the example hand) (%):', value: 173, min: 40, max: 250, step: 1 },
            { id: 'sliderUiTileDeckSets', type: 'slider', label: 'Set displays (%):', value: 173, min: 40, max: 250, step: 1 },
        ], SIZES_CONTENT['Draw, discard, build sets'] = addSubgroup(sizesContent, 'Draw, discard, build sets'), 'UI_SIZES_1');
        addControls([
            { id: 'sliderUiHandTileGap', type: 'slider', label: 'Hand displays: tile spacing (px):', value: 2, min: 0, max: 40, step: 1 },
            { id: 'sliderUiHandSetGap', type: 'slider', label: 'Hand displays: set spacing (px):', value: 4, min: 0, max: 60, step: 1 },
            { id: 'sliderUiSetTileGap', type: 'slider', label: 'Set displays: tile spacing (px):', value: 6, min: 0, max: 40, step: 1 },
        ], SIZES_CONTENT['Draw, discard, build sets'], 'UI_SIZES_1B');
        ['sliderUiTileDeckPanelB', 'sliderUiTileDeckSets', 'sliderUiHandTileGap', 'sliderUiHandSetGap', 'sliderUiSetTileGap'].forEach(function (i) { SIZES_GROUP_OF[i] = 'Draw, discard, build sets'; });
        // The first display of that panel (shapes, colors, fills and the three example tiles tied to them by lines), Leis 12-22: a subgroup of its own.
        addControls([
            { id: 'sliderUiInfoTiles', type: 'slider', label: 'Tile size, all 12 tiles (%):', value: 173, min: 40, max: 250, step: 1 },
            { id: 'sliderUiInfoTileGap', type: 'slider', label: 'Tile spacing, top 9 tiles (px):', value: 19, min: 0, max: 80, step: 1 },
            { id: 'sliderUiInfoSetGap', type: 'slider', label: 'Set spacing, between Color, Shape and Fill (px):', value: 90, min: 0, max: 300, step: 1 },
            { id: 'sliderUiInfoTileGap3', type: 'slider', label: 'Tile spacing, bottom 3 tiles (px):', value: 72, min: 0, max: 250, step: 1 },
            { id: 'sliderUiInfoDrop', type: 'slider', label: 'Bottom 3 tiles: shift down (px):', value: 64, min: 0, max: 250, step: 1 },
        ], SIZES_CONTENT['Tile info display'] = addSubgroup(sizesContent, 'Tile info display'), 'UI_SIZES_1C');
        ['sliderUiInfoTiles', 'sliderUiInfoTileGap', 'sliderUiInfoSetGap', 'sliderUiInfoTileGap3', 'sliderUiInfoDrop'].forEach(function (i) { SIZES_GROUP_OF[i] = 'Tile info display'; });
        addControls([
            { id: 'sliderUiTileFullDeck', type: 'slider', label: 'Full deck tiles (%):', value: 100, min: 40, max: 250, step: 1 },
        ], SIZES_CONTENT['Full deck panel'] = addSubgroup(sizesContent, 'Full deck panel'), 'UI_SIZES_2');
        addControls([
            { id: 'sliderUiFullTileGap', type: 'slider', label: 'Full deck: tile spacing (px):', value: 6, min: 0, max: 40, step: 1 },
            { id: 'sliderUiFullSetGap', type: 'slider', label: 'Full deck: set spacing, between the color matrices (px):', value: 12, min: 0, max: 80, step: 1 },
        ], SIZES_CONTENT['Full deck panel'], 'UI_SIZES_2B');
        ['sliderUiTileFullDeck', 'sliderUiFullTileGap', 'sliderUiFullSetGap'].forEach(function (i) { SIZES_GROUP_OF[i] = 'Full deck panel'; });
        addControls([
            { id: 'sliderUiTileHowTo', type: 'slider', label: 'How to play tiles (%):', value: 100, min: 40, max: 250, step: 1 },
            { id: 'sliderUiTileHowToB', type: 'slider', label: 'How to play tiles (B) (%):', value: 100, min: 40, max: 250, step: 1 },
        ], SIZES_CONTENT['How to play'] = addSubgroup(sizesContent, 'How to play'), 'UI_SIZES_3');
        addControls([
            { id: 'sliderUiHowHandTileGap', type: 'slider', label: 'How to play hands: tile spacing (px):', value: 2, min: 0, max: 40, step: 1 },
            { id: 'sliderUiHowHandSetGap', type: 'slider', label: 'How to play hands: set spacing (px):', value: 4, min: 0, max: 60, step: 1 },
            { id: 'sliderUiHowSetTileGap', type: 'slider', label: 'How to play sets: tile spacing (px):', value: 6, min: 0, max: 40, step: 1 },
        ], SIZES_CONTENT['How to play'], 'UI_SIZES_3B');
        ['sliderUiTileHowTo', 'sliderUiTileHowToB', 'sliderUiHowHandTileGap', 'sliderUiHowHandSetGap', 'sliderUiHowSetTileGap'].forEach(function (i) { SIZES_GROUP_OF[i] = 'How to play'; });
        addControls([
            { id: 'sliderUiTileScale', type: 'slider', label: 'Table tile size (%):', value: 100, min: 60, max: 160, step: 1 },
            { id: 'sliderUiTileOppHand', type: 'slider', label: 'Opponent hand tiles size (%):', value: 100, min: 40, max: 250, step: 1 },
            { id: 'sliderUiTileOppExposed', type: 'slider', label: 'Opponent exposed sets size (%):', value: 100, min: 40, max: 250, step: 1 },
            { id: 'sliderUiTilePlayerHand', type: 'slider', label: 'Your hand tiles size (%):', value: 100, min: 40, max: 250, step: 1 },
            { id: 'sliderUiTilePlayerExposed', type: 'slider', label: 'Your exposed sets size (%):', value: 100, min: 40, max: 250, step: 1 },
            { id: 'sliderUiTileDiscard', type: 'slider', label: 'Discarded tiles size (%):', value: 100, min: 40, max: 250, step: 1 },
            { id: 'sliderUiTileLatest', type: 'slider', label: 'Most recent discard size (%):', value: 100, min: 40, max: 250, step: 1 },
            { id: 'sliderUiTileDrawn', type: 'slider', label: 'Drawn tile size (%):', value: 100, min: 40, max: 250, step: 1 },
        ], SIZES_CONTENT['Game table'] = addSubgroup(sizesContent, 'Game table'), 'UI_SIZES_4');
        ['sliderUiTileScale', 'sliderUiTileOppHand', 'sliderUiTileOppExposed', 'sliderUiTilePlayerHand', 'sliderUiTilePlayerExposed', 'sliderUiTileDiscard', 'sliderUiTileLatest', 'sliderUiTileDrawn'].forEach(function (i) { SIZES_GROUP_OF[i] = 'Game table'; });
        addControls([
            { id: 'sliderUiSketchWidth', type: 'slider', label: 'Set sketcher: width of all section panels (px):', value: 1400, min: 600, max: 3000, step: 10 },
            { id: 'sliderUiSketchTiles', type: 'slider', label: 'Set Sketcher example tiles (%):', value: 100, min: 40, max: 250, step: 1 },
        ], SIZES_CONTENT['Set sketcher'] = addSubgroup(sizesContent, 'Set sketcher'), 'UI_SIZES_5');
        ['sliderUiSketchWidth', 'sliderUiSketchTiles'].forEach(function (i) { SIZES_GROUP_OF[i] = 'Set sketcher'; });
        addControls([
            { id: 'sliderUiPanelGap', type: 'slider', label: 'Panel gap (px):', value: 20, min: 0, max: 80, step: 1 },
            { id: 'sliderUiPanelSnap', type: 'slider', label: 'Panel grid snap (px, 0 = off):', value: 10, min: 0, max: 100, step: 1 },
            { id: 'sliderUiPanelEdge', type: 'slider', label: 'Panel edge padding (px, panels only):', value: 16, min: 0, max: 80, step: 1 },
        ], SIZES_CONTENT['Panel layout'] = addSubgroup(sizesContent, 'Panel layout'), 'UI_SIZES_6');
        ['sliderUiPanelGap', 'sliderUiPanelSnap'].forEach(function (i) { SIZES_GROUP_OF[i] = 'Panel layout'; });
        addControls([
            { id: 'chkUiShowChroma', type: 'checkbox', label: 'Show ChroMaJong tab:', value: true },
            { id: 'chkUiShowLexi', type: 'checkbox', label: 'Show LexiJong tab:', value: false },
            { id: 'chkUiPanelEdit', type: 'checkbox', label: 'Panel sizing mode (drag, resize, add, delete panels):', value: false },
        ], addSubgroup(uiContent, 'Startup page'), 'UI_STARTUP');
        addControls([
            { id: 'chkUiGameStateCopy', type: 'checkbox', label: 'Copy game state button in the game (for bug reports):', value: false },
        ], addSubgroup(uiContent, 'Game debug'), 'UI_DEBUG');
        buildTextTypes(uiContent);
        buildEditorToggle(TEXT_ROOT);
        // Classes added earlier: built now so the panel's restore below fills in their saved settings.
        var start = null;
        try { start = (JSON.parse(localStorage.getItem('chromajong.devpanel.v1') || '{}').extra || {}).textClasses; } catch (e) { /* none */ }
        if (!start && app().getTextClasses) start = app().getTextClasses();
        if (start) loadTxc(start, false);
    }

    window.chromaDevSetup = function () {
        buildUi();
        buildGameSetup();
        var baseCapture = devSaveCaptureExtra;
        devSaveCaptureExtra = function () {
            var out = baseCapture ? baseCapture() : {};
            out.textClasses = JSON.parse(JSON.stringify(TXC));
            return out;
        };
        devSaveApplyExtra = function (extra) {
            if (extra && extra.textClasses) loadTxc(extra.textClasses, true);
            repairText();
        };
        // Save also keeps the app text edits and the startup page panel layout (for everyone), next to the main deck.
        var prevCapture = devSaveCaptureExtra;
        devSaveCaptureExtra = function () {
            var out = prevCapture ? prevCapture() : {};
            if (window.chromaAppText) { var t = window.chromaAppText.get(); if (Object.keys(t).length) out.appText = t; }
            if (window.chromaBlockLayout) { out.blockLayout = window.chromaBlockLayout.get() || null; }
            // Dev annotations (kept in this browser while you work) go up with everything else.
            try { var an = localStorage.getItem('chromajong.annotations'); if (an) out.annotations = JSON.parse(an); } catch (e) { /* none */ }
            if (window.chromaRulesList) { var rl = window.chromaRulesList.get(); if (rl) out.rulesList = rl; }
            if (window.chromaPanelLayout) { var l = window.chromaPanelLayout.get(); out.panelLayout = l || null; }
            return out;
        };
        // The dev panel's text edit button also turns on editing of the app's own text.
        var teb = document.getElementById('devTextEditModeBtn');
        if (teb) {
            var syncTextEdit = function () { setValue('chkUiTextEdit', teb.classList.contains('active')); };
            new MutationObserver(syncTextEdit).observe(teb, { attributes: true, attributeFilter: ['class'] });
            syncTextEdit();
        }
        // Live push to the app: any change inside the panel on one of our own controls.
        var panel = document.getElementById('devPanel');
        function onEdit(e) {
            var el = e.target;
            if (!el || !el.id || !OWNED[el.id]) return;
            setValue(el.id, readControl(el.id));
        }
        panel.addEventListener('input', onEdit);
        panel.addEventListener('change', onEdit);
        window.chromaDevReload = pushAll;
        // Live sync for every other way a value changes without an input event: Reset, Undo/Redo, a saved settings
        // state's "Use", Import, hotkeys. The panel sets those values directly, so watch our own controls and push
        // any change to the page right away (no Save or refresh needed; Save still stores it).
        var last = {};
        function pushChanged() {
            Object.keys(OWNED).forEach(function (id) {
                var v = readControl(id);
                if (v === undefined || (typeof v === 'number' && isNaN(v))) return;
                if (last[id] === v) return;
                last[id] = v;
                setValue(id, v);
            });
        }
        // Edit modes (panel sizing, text edit) always start OFF after a refresh, even when saved while on: until the first real click
        // on the page, anything that restores them is switched back off.
        var userActed = false;
        document.addEventListener('pointerdown', function (ev) { if (ev.isTrusted) userActed = true; }, true);
        function modesOff() {
            if (userActed || window.chromaModesUnlocked) return;
            var cb = document.getElementById('chkUiPanelEdit');
            if (cb && cb.checked) { cb.checked = false; cb.dispatchEvent(new Event('input', { bubbles: true })); cb.dispatchEvent(new Event('change', { bubbles: true })); }
            setValue('chkUiPanelEdit', false);
            var tb = document.getElementById('devTextEditModeBtn');
            if (tb && tb.classList.contains('active')) tb.click();
            setValue('chkUiTextEdit', false);
        }
        modesOff();
        var offTries = 0;
        var offTimer = setInterval(function () { modesOff(); if (userActed || ++offTries > 75) clearInterval(offTimer); }, 200);
        setInterval(function () { if (document.documentElement.classList.contains('chroma-dragging')) return; pushChanged(); repairText(); }, 200); // not while a panel is being dragged (PanelGrid)
        // After the panel's own restore has run (it happens at the end of ensureDevPanelBuilt()).
        setTimeout(pushAll, 0);
        setTimeout(pushAll, 600);
    };
})();
