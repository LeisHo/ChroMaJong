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
            { key: 'Preset', label: 'Hand size:', type: 'select', value: 'standard_12', options: [{ value: 'standard_12', text: 'Standard (12 tiles)' }, { value: 'quick_9', text: 'Quick (9 tiles)' }] },
        ],
        Rules: [
            { key: 'MinWinPoints', label: 'Minimum points to win:', type: 'slider', value: 4, min: 0, max: 36, step: 1 },
            { key: 'SpecialCopies', label: 'Copies of each special:', type: 'slider', value: 4, min: 1, max: 8, step: 1 },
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
            { key: 'ColorCodeDiscards', label: 'Color-code discards by player', type: 'checkbox', value: true },
            { key: 'HandCheck', label: 'Hand check: can I still win?', type: 'checkbox', value: false },
            { key: 'SetLabels', label: 'Label my exposed sets', type: 'checkbox', value: false },
            { key: 'OppSetLabels', label: 'Label opponents\' sets', type: 'checkbox', value: false },
            { key: 'OppWaits', label: 'Show what opponents wait for', type: 'checkbox', value: false },
        ],
    };
    var PREFIX = { slider: 'sliderGs', select: 'selectGs', checkbox: 'chkGs' };

    // Decks saved in the Set Sketcher (this browser): the "Main deck" setting picks the one the main game uses for everyone.
    function deckOptions() {
        var opts = [{ value: '', text: 'Pair copy (default)' }];
        try {
            var st = JSON.parse(localStorage.getItem('mauvejaune.sketcher.variants.v1') || '{}');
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
                list.filter(function (x) { return String(x.name).trim().toLowerCase() === 'pair copy'; })[0];
            return v ? { id: v.id, name: v.name, workspace: v.workspace } : null;
        } catch (e) { return null; }
    }

    function buildGameSetup() {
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
                ctrls.push({ id: 'chkGsShow' + g.key, type: 'checkbox', label: 'Show to players', value: true });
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
        });
    }

    // ---------------- UI ----------------

    // ---- Text types: each gets its own font, size, weight and letter spacing (applied by src/devpanel/devSettings.ts) ----
    // Families: the "Apply to all similar" button next to a font copies it to every type of the same family.
    var TEXT_TYPES = [
        { group: 'Game Title', key: 'GameTitle', family: 'title' },
        { group: 'Page header', key: 'PageHeader', family: 'page', subs: [
            { group: 'Sub title', key: 'PageSub' }, { group: 'Tertiary title', key: 'PageTertiary' }, { group: 'Other text', key: 'PageOther' } ] },
        { group: 'Sub header', key: 'SubHeader', family: 'sub', subs: [
            { group: 'Sub title', key: 'SubSub' }, { group: 'Tertiary title', key: 'SubTertiary' }, { group: 'Other text', key: 'SubOther' } ] },
        { group: 'Sub sub header', key: 'SubSubHeader', family: 'ssh', subs: [
            { group: 'Sub title', key: 'SubSubSub' }, { group: 'Tertiary title', key: 'SubSubTertiary' }, { group: 'Other text', key: 'SubSubOther' } ] },
        { group: 'Body text', key: 'Body', family: 'body' },
        { group: 'Buttons', key: 'Buttons', family: 'buttons' },
        { group: 'Labels', key: 'Labels', family: 'labels' },
        { group: 'Small print', key: 'SmallPrint', family: 'small' },
    ];
    var FONT_LIST = ['Inter', 'Fraunces', 'Arial', 'Helvetica', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Times New Roman',
        'Georgia', 'Garamond', 'Courier New', 'Lucida Console', 'Impact', 'Comic Sans MS', 'Palatino', 'Segoe UI',
        'Calibri', 'Cambria', 'Century Gothic', 'Rockwell', 'Consolas'];
    var FONT_OPTS = [{ value: '', text: 'As designed' }].concat(FONT_LIST.map(function (f) { return { value: f, text: f }; }));

    function buildTextTypes(uiContent) {
        var textContent = addSubgroup(uiContent, 'Text');
        function typeControls(t) {
            return [
                { id: 'selectUiFont' + t.key, type: 'select', label: 'Font:', value: '', options: FONT_OPTS },
                { id: 'sliderUiSize' + t.key, type: 'slider', label: 'Size (px, 0 = as designed):', value: 0, min: 0, max: 96, step: 1 },
                { id: 'sliderUiWeight' + t.key, type: 'slider', label: 'Weight (0 = as designed):', value: 0, min: 0, max: 900, step: 100 },
                { id: 'sliderUiSpacing' + t.key, type: 'slider', label: 'Letter spacing (px, -2 = as designed):', value: -2, min: -2, max: 12, step: 0.1 },
                { id: 'chkUiItalic' + t.key, type: 'checkbox', label: 'Italic', value: false },
                { id: 'chkUiCaps' + t.key, type: 'checkbox', label: 'Capitalize', value: false },
            ];
        }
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
            addControls(typeControls(top), content, 'UI_TEXT_' + top.key.toUpperCase());
            addApplyButton('selectUiFont' + top.key, familyKeys(top));
            (top.subs || []).forEach(function (sub) {
                var sc = addSubgroup(content, sub.group);
                addControls(typeControls(sub), sc, 'UI_TEXT_' + sub.key.toUpperCase());
                addApplyButton('selectUiFont' + sub.key, familyKeys(top));
            });
        });
    }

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
        addControls([
            { id: 'sliderUiScale', type: 'slider', label: 'UI size (%):', value: 100, min: 60, max: 160, step: 1 },
            { id: 'sliderUiTileScale', type: 'slider', label: 'Table tile size (%):', value: 100, min: 60, max: 160, step: 1 },
            { id: 'sliderUiTileOppHand', type: 'slider', label: 'Opponent hand tiles size (%):', value: 100, min: 40, max: 250, step: 1 },
            { id: 'sliderUiTileOppExposed', type: 'slider', label: 'Opponent exposed sets size (%):', value: 100, min: 40, max: 250, step: 1 },
            { id: 'sliderUiTilePlayerHand', type: 'slider', label: 'Your hand tiles size (%):', value: 100, min: 40, max: 250, step: 1 },
            { id: 'sliderUiTilePlayerExposed', type: 'slider', label: 'Your exposed sets size (%):', value: 100, min: 40, max: 250, step: 1 },
            { id: 'sliderUiTileDiscard', type: 'slider', label: 'Discarded tiles size (%):', value: 100, min: 40, max: 250, step: 1 },
            { id: 'sliderUiTileLatest', type: 'slider', label: 'Most recent discard size (%):', value: 100, min: 40, max: 250, step: 1 },
            { id: 'sliderUiTileDrawn', type: 'slider', label: 'Drawn tile size (%):', value: 100, min: 40, max: 250, step: 1 },
            { id: 'sliderUiRadius', type: 'slider', label: 'Corner roundness (%):', value: 100, min: 0, max: 250, step: 5 },
        ], addSubgroup(uiContent, 'Sizes'), 'UI_SIZES');
        addControls([
            { id: 'chkUiShowChroma', type: 'checkbox', label: 'Show ChroMaJong tab:', value: true },
            { id: 'chkUiShowLexi', type: 'checkbox', label: 'Show LexiJong tab:', value: false },
        ], addSubgroup(uiContent, 'Startup page'), 'UI_STARTUP');
        buildTextTypes(uiContent);
    }

    window.chromaDevSetup = function () {
        buildUi();
        buildGameSetup();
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
        // After the panel's own restore has run (it happens at the end of ensureDevPanelBuilt()).
        setTimeout(pushAll, 0);
        setTimeout(pushAll, 600);
    };
})();
