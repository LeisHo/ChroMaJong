// ChroMaJong's own dev panel settings (template step 3/4). Loaded BEFORE dev-panel.js; the template calls
// window.chromaDevSetup() from inside ensureDevPanelBuilt(), after its built-in groups exist.
//
// Groups:
//   UI          (built-in, mandatory) - Colors, Sizes and Font subgroups for the app's look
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
            { key: 'PauseMs', label: 'Discard pause (ms):', type: 'slider', value: 1500, min: 0, max: 5000, step: 100 },
        ],
        Display: [
            { key: 'ShowGuide', label: 'Show rules guide', type: 'checkbox', value: true },
            { key: 'CenterDiscardPool', label: 'Discards in the center', type: 'checkbox', value: true },
            { key: 'CenterSorted', label: 'Center discards sorted', type: 'checkbox', value: false },
            { key: 'ColorCodeDiscards', label: 'Color-code discards by player', type: 'checkbox', value: true },
        ],
    };
    var PREFIX = { slider: 'sliderGs', select: 'selectGs', checkbox: 'chkGs' };

    function buildGameSetup() {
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
                ctrls.push({ id: 'chkGsLock' + g.key, type: 'checkbox', label: '   Lock (players cannot change)', value: false });
            });
            addControls(ctrls, content, 'GAME_SETUP_' + sub.toUpperCase());
        });
    }

    // ---------------- UI ----------------
    var FONT_OPTIONS = [{ value: '', text: 'Default (Inter)' }].concat([
        'Arial', 'Helvetica', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Times New Roman', 'Georgia', 'Garamond',
        'Courier New', 'Lucida Console', 'Impact', 'Comic Sans MS', 'Palatino', 'Segoe UI', 'Calibri', 'Cambria',
        'Century Gothic', 'Rockwell', 'Consolas',
    ].map(function (f) { return { value: f, text: f }; }));

    function buildUi() {
        var uiTitle = document.querySelector('#desktopTabContent > .dev-section > .dev-section-title[data-sid="UI"]');
        if (!uiTitle) { console.warn('chroma dev settings: built-in UI group not found'); return; }
        var uiContent = uiTitle.nextElementSibling;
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
            { id: 'sliderUiRadius', type: 'slider', label: 'Corner roundness (%):', value: 100, min: 0, max: 250, step: 5 },
        ], addSubgroup(uiContent, 'Sizes'), 'UI_SIZES');
        addControls([
            { id: 'selectUiFont', type: 'select', label: 'App font:', value: '', options: FONT_OPTIONS },
            { id: 'sliderUiFontWeight', type: 'slider', label: 'Text weight:', value: 400, min: 300, max: 900, step: 100 },
        ], addSubgroup(uiContent, 'Font'), 'UI_FONT');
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
