// Dev panel group "Identity & Dealer": seat identities (dealer = Clover), rolled identities (one die per player) and
// property roles (dealer = Clover, Color / Shape / Fill roll shared values). Built from chroma-dev-settings.js
// (buildGameSetup calls window.chromaIdentityPanel with that file's own helpers, so every control here is pushed live
// to the app like all the others and saved with the panel's Save).
//
// The defaults below must match ID_DEFAULTS in shared/identity.ts (tools/check-identity-spec.mjs compares them).
// Rows that do not apply to the chosen type are greyed out (not hidden); every slider can be typed past its ends.
(function () {
    var SYM = [
        { value: 'swirl', text: 'Swirl' }, { value: 'plus', text: 'Plus' }, { value: 'squiggle', text: 'Squiggle' },
        { value: 'moon', text: 'Moon' }, { value: 'sun', text: 'Sun' }, { value: 'clover', text: 'Clover' }
    ];
    var DEALER_SYM = [{ value: 'clover', text: 'Clover' }, { value: 'moon', text: 'Moon' }, { value: 'sun', text: 'Sun' }, { value: 'swirl', text: 'Swirl' }, { value: 'plus', text: 'Plus' }, { value: 'squiggle', text: 'Squiggle' }];
    var PROPS = [{ value: 'color', text: 'Color' }, { value: 'shape', text: 'Shape' }, { value: 'fill', text: 'Fill' }, { value: 'count', text: 'Count (decks with numbers)' }];

    // Conditions: g(id) = current value of a control.
    var C = {
        on: function (g) { return g('chkIdEnabled') === true; },
        seats: function (g) { return C.on(g) && g('selectIdFamily') === 'seats'; },
        rolled: function (g) { return C.on(g) && g('selectIdFamily') === 'rolled'; },
        roles: function (g) { return C.on(g) && g('selectIdFamily') === 'roles'; },
        dealer: function (g) { return C.seats(g) || C.roles(g) || (C.rolled(g) && g('selectIdStyle') === 'B'); },
        dealerFixed: function (g) { return C.dealer(g) && g('selectIdDealerPick') === 'fixed'; },
        rotate: function (g) { return C.rolled(g) && g('selectIdRollTiming') === 'cycle'; },
        styleB: function (g) { return C.rolled(g) && g('selectIdStyle') === 'B'; },
        noDup: function (g) { return C.rolled(g) && g('chkIdNoDuplicates') === true; },
        cloverFaces: function (g) { return C.rolled(g) && Number(g('sliderIdCloverFaces')) > 0; },
        seatTriple: function (g) { return C.seats(g) && g('chkIdSeatTripleOn') === true; },
        seatQuad: function (g) { return C.seats(g) && g('chkIdSeatQuadOn') === true; },
        seatColor: function (g) { return C.seats(g) && g('chkIdSeatColorOn') === true; },
        seatFill: function (g) { return C.seats(g) && g('chkIdSeatFillOn') === true; },
        seatSetColor: function (g) { return C.seats(g) && g('chkIdSeatSetColorOn') === true; },
        seatSetFill: function (g) { return C.seats(g) && g('chkIdSeatSetFillOn') === true; },
        valHand: function (g) { return C.rolled(g) && g('chkIdValHandOn') === true; },
        valSet: function (g) { return C.rolled(g) && g('chkIdValSetOn') === true; },
        rolesShared: function (g) { return C.roles(g) && g('selectIdRolesScope') === 'shared'; },
        rolesStacks: function (g) { return C.roles(g) && g('chkIdRolesDealerStacks') === true; },
        rolesReplaces: function (g) { return C.roles(g) && g('chkIdRolesDealerStacks') !== true; },
        rolesOwnPts: function (g) { return C.roles(g) && g('selectIdRolesScope') === 'shared' && g('chkIdRolesOwnBonus') === true; },
        rolesHand: function (g) { return C.roles(g) && g('chkIdRolesHandOn') === true; },
        rolesSet: function (g) { return C.roles(g) && g('chkIdRolesSetOn') === true; },
        cloverDealer: function (g) { return C.seats(g) || (C.styleB(g) && g('selectIdStyleBClover') === 'replace'); },
        cloverStack: function (g) { return C.styleB(g) && g('selectIdStyleBClover') === 'stack'; },
        cloverMany: function (g) { return C.cloverFaces(g); },
        cloverQuad: function (g) { return C.seats(g) || C.roles(g) || C.styleB(g) || C.cloverFaces(g); },
        checks: function (g) { return C.on(g); },
        bot: function (g) { return C.on(g) && g('chkIdBotOn') === true; },
        anim: function (g) { return C.on(g) && g('chkIdAnimOn') === true; },
        badges: function (g) { return C.on(g) && g('chkIdShowBadges') === true; }
    };

    function slider(id, label, value, min, max, step) { return { id: id, type: 'slider', label: label, value: value, min: min, max: max, step: step || 1 }; }
    function check(id, label, value) { return { id: id, type: 'checkbox', label: label, value: value }; }
    function select(id, label, value, options) { return { id: id, type: 'select', label: label, value: value, options: options }; }
    function row(ctrl, when) { ctrl.when = when || C.on; return ctrl; }

    var SPEC = [
        { name: 'Identity: switch and type', rows: [
            row(check('chkIdEnabled', 'Identity system on (off = the game plays exactly as before):', false), function () { return true; }),
            row(select('selectIdFamily', 'Identity type:', 'seats', [
                { value: 'seats', text: 'Seats: dealer is the Clover, a special tile per seat' },
                { value: 'rolled', text: 'Rolled: one die per player gives one value' },
                { value: 'roles', text: 'Roles: dealer is the Clover, Color / Shape / Fill roll shared values' }
            ]))
        ] },
        { name: 'Identity: when it is rolled', rows: [
            row(select('selectIdRollTiming', 'Roll the dice:', 'cycle', [{ value: 'cycle', text: 'Once before each cycle' }, { value: 'round', text: 'Before every round (identities only; dealer rotates)' }]), function (g) { return C.on(g) && g('selectIdFamily') !== 'seats'; }),
            row(slider('sliderIdCycleRounds', 'Rounds in a cycle (0 = one per player):', 0, 0, 24, 1)),
            row(check('chkIdRollRotate', 'Rolled values pass clockwise every round:', false), C.rotate)
        ] },
        { name: 'Identity: dealer', rows: [
            row(select('selectIdDealerPick', 'First dealer of a cycle:', 'random', [{ value: 'random', text: 'Rolled (random seat)' }, { value: 'fixed', text: 'Fixed seat' }]), C.dealer),
            row(slider('sliderIdDealerSeat', 'Fixed dealer seat (1 = first player):', 1, 1, 6, 1), C.dealerFixed),
            row(check('chkIdDealerMoves', 'Dealer moves clockwise every round:', true), C.dealer),
            row(check('chkIdDealerKeeps', 'Dealer keeps the deal after winning:', false), C.dealer),
            row(check('chkIdDealerStarts', 'Dealer takes the first turn:', false), C.dealer),
            row(select('selectIdDealerSpecial', 'Dealer\'s special tile (the Clover):', 'clover', DEALER_SYM), C.dealer)
        ] },
        { name: 'Seats: special per seat', rows: [
            row(select('selectIdSeat1', 'Seat 1 clockwise from the dealer:', 'swirl', SYM), C.seats),
            row(select('selectIdSeat2', 'Seat 2 clockwise from the dealer:', 'plus', SYM), C.seats),
            row(select('selectIdSeat3', 'Seat 3 clockwise from the dealer:', 'squiggle', SYM), C.seats),
            row(select('selectIdSeatExtra', 'Seats past the 4th (5 to 6 players):', 'none', [{ value: 'none', text: 'No identity' }, { value: 'repeat', text: 'Repeat seats 1 to 3' }]), C.seats)
        ] },
        { name: 'Seats: own special set bonus', rows: [
            row(check('chkIdSeatTripleOn', 'Triple of my own special pays:', true), C.seats),
            row(slider('sliderIdSeatTriplePts', 'Triple of my own special (pts):', 1, 0, 20, 1), C.seatTriple),
            row(check('chkIdSeatQuadOn', 'Quad of my own special pays:', true), C.seats),
            row(slider('sliderIdSeatQuadPts', 'Quad of my own special (pts):', 1, 0, 20, 1), C.seatQuad)
        ] },
        { name: 'Seats: whole hand bonus', rows: [
            row(check('chkIdSeatColorOn', 'Whole hand in my seat\'s color pays:', true), C.seats),
            row(slider('sliderIdSeatColorPts', 'Whole hand in my color (pts):', 1, 0, 20, 1), C.seatColor),
            row(check('chkIdSeatFillOn', 'Whole hand in my seat\'s fill pays:', true), C.seats),
            row(slider('sliderIdSeatFillPts', 'Whole hand in my fill (pts):', 1, 0, 20, 1), C.seatFill),
            row(check('chkIdSeatStack', 'Color and fill bonuses stack:', true), C.seats)
        ] },
        { name: 'Seats: each matching set bonus', rows: [
            row(check('chkIdSeatSetColorOn', 'Each set in my color pays:', false), C.seats),
            row(slider('sliderIdSeatSetColorPts', 'Each set in my color (pts):', 1, 0, 20, 1), C.seatSetColor),
            row(check('chkIdSeatSetFillOn', 'Each set in my fill pays:', false), C.seats),
            row(slider('sliderIdSeatSetFillPts', 'Each set in my fill (pts):', 1, 0, 20, 1), C.seatSetFill)
        ] },
        { name: 'Rolled: the die', rows: [
            row(select('selectIdStyle', 'Style:', 'A', [{ value: 'A', text: 'A: everyone rolls, no dealer' }, { value: 'B', text: 'B: rotating dealer is the Clover, the others roll' }]), C.rolled),
            row(select('selectIdStyleBClover', 'Style B: dealer\'s Clover and rolled value:', 'replace', [{ value: 'replace', text: 'Clover replaces the rolled value' }, { value: 'stack', text: 'Clover stacks with the rolled value' }]), C.styleB),
            row(check('chkIdDieColor', 'Die has the colors:', true), C.rolled),
            row(check('chkIdDieShape', 'Die has the shapes:', true), C.rolled),
            row(check('chkIdDieFill', 'Die has the fills:', true), C.rolled),
            row(check('chkIdDieCount', 'Die has the counts (decks with numbers):', true), C.rolled),
            row(slider('sliderIdFacesPerValue', 'Faces per value:', 1, 1, 6, 1), C.rolled),
            row(slider('sliderIdCloverFaces', 'Clover faces (0 = d9, 1 = d10, 3 = d12):', 0, 0, 12, 1), C.rolled),
            { id: 'idDieReadout', type: 'note', when: C.rolled }
        ] },
        { name: 'Rolled: shared values', rows: [
            row(check('chkIdNoDuplicates', 'Players may not share a value:', false), C.rolled),
            row(check('chkIdCloverRepeat', 'Several players may still be the Clover:', true), C.noDup)
        ] },
        { name: 'Rolled: bonuses', rows: [
            row(check('chkIdValHandOn', 'Whole hand in my value pays:', true), C.rolled),
            row(slider('sliderIdValHandPts', 'Whole hand in my value (pts):', 1, 0, 20, 1), C.valHand),
            row(check('chkIdValSetOn', 'Each set in my value pays:', false), C.rolled),
            row(slider('sliderIdValSetPts', 'Each set in my value (pts):', 1, 0, 20, 1), C.valSet),
            row(check('chkIdValStack', 'Whole hand and each-set points stack:', true), C.rolled)
        ] },
        { name: 'Roles: dice and roles', rows: [
            row(select('selectIdRole1', 'Role 1 clockwise from the dealer rolls for:', 'color', PROPS), C.roles),
            row(select('selectIdRole2', 'Role 2 clockwise from the dealer rolls for:', 'shape', PROPS), C.roles),
            row(select('selectIdRole3', 'Role 3 clockwise from the dealer rolls for:', 'fill', PROPS), C.roles),
            row(slider('sliderIdRolesFaces', 'Faces per value on a role die (3 values x 2 = d6):', 2, 1, 6, 1), C.roles),
            row(select('selectIdRolesScope', 'Who scores from the rolled values:', 'own', [{ value: 'own', text: 'Only the role\'s own value' }, { value: 'shared', text: 'Everyone, from all rolled values (they stack)' }]), C.roles)
        ] },
        { name: 'Roles: points', rows: [
            row(slider('sliderIdRolesPts', 'Match on a rolled value (pts):', 1, 0, 20, 1), C.roles),
            row(check('chkIdRolesOwnBonus', 'A match on my own role\'s value pays extra:', true), C.rolesShared),
            row(slider('sliderIdRolesOwnPts', 'Match on my own role\'s value (pts):', 2, 0, 20, 1), C.rolesOwnPts),
            row(check('chkIdRolesDealerStacks', 'Dealer\'s Clover stacks with the shared values (off: Clover replaces them):', false), C.roles),
            row(slider('sliderIdRolesCloverPts', 'Clover set, Clover replaces the values (pts):', 3, 0, 20, 1), C.rolesReplaces),
            row(slider('sliderIdRolesCloverStackPts', 'Clover set, Clover stacks with the values (pts):', 2, 0, 20, 1), C.rolesStacks)
        ] },
        { name: 'Roles: whole hand and sets', rows: [
            row(check('chkIdRolesHandOn', 'Whole hand in a rolled value pays:', true), C.roles),
            row(check('chkIdRolesSetOn', 'Each set in a rolled value pays:', false), C.roles),
            row(check('chkIdRolesStack', 'Whole hand and each-set points stack:', true), function (g) { return C.rolesHand(g) && C.rolesSet(g); })
        ] },
        { name: 'Clover: points', rows: [
            row(slider('sliderIdCloverDealerPts', 'Dealer\'s Clover set (pts):', 2, 0, 20, 1), C.cloverDealer),
            row(slider('sliderIdCloverStackPts', 'Dealer\'s Clover set, stacked with a rolled value (pts):', 1, 0, 20, 1), C.cloverStack),
            row(slider('sliderIdCloverRolledPts', 'Rolled Clover set, few Clover faces (pts):', 2, 0, 20, 1), C.cloverFaces),
            row(slider('sliderIdCloverRolledManyPts', 'Rolled Clover set, many Clover faces (pts):', 1, 0, 20, 1), C.cloverMany),
            row(slider('sliderIdCloverManyFaces', '"Many" starts at this many Clover faces:', 3, 1, 12, 1), C.cloverMany),
            row(slider('sliderIdCloverQuadExtra', 'Extra for a Clover quad (pts):', 0, 0, 20, 1), C.cloverQuad),
            row(select('selectIdCloverMode', 'The points above are:', 'ontop', [
                { value: 'ontop', text: 'On top of the deck\'s Clover points' }, { value: 'total', text: 'The total (deck points included)' }]), C.on),
            row(slider('sliderIdCloverDeckPts', 'Deck pays per Clover set (pts, for "total"):', 2, 0, 20, 1), function (g) { return C.on(g) && g('selectIdCloverMode') === 'total'; })
        ] },
        { name: 'Identity: what counts in a check', rows: [
            row(select('selectIdSpecialsInChecks', 'Special tiles in whole-hand and set checks:', 'skip', [
                { value: 'skip', text: 'Skipped (not counted)' }, { value: 'own', text: 'Count by their own color and fill' }, { value: 'break', text: 'Break the match' }]), C.checks),
            row(check('chkIdPairCounts', 'The pair counts in a whole-hand check:', true), C.checks),
            row(slider('sliderIdMinTiles', 'Whole hand needs this many counted tiles:', 3, 0, 14, 1), C.checks)
        ] },
        { name: 'Identity: bonus scoring', rows: [
            row(check('chkIdBonusOnDealt', 'Bonus also on a dealt winning hand:', false), C.on),
            row(check('chkIdBonusCap', 'Max points also caps the bonus:', false), C.on),
            row(check('chkIdBonusCountsToMin', 'Identity bonus counts toward the minimum win points:', false), C.on),
            row(slider('sliderIdBonusMax', 'Most identity points per win (0 = no limit):', 0, 0, 50, 1), C.on)
        ] },
        { name: 'Identity: bots', rows: [
            row(check('chkIdBotOn', 'Bots play for their identity bonus:', true), C.on),
            row(slider('sliderIdBotKeep', 'Bots keep tiles that fit their identity (strength):', 25, 0, 200, 1), C.bot),
            row(check('chkIdBotClaimOwn', 'Bots always claim a set of their own special:', true), C.bot)
        ] },
        { name: 'Dice roll: animation', rows: [
            row(check('chkIdAnimOn', 'Show the dice roll before a new roll:', true), C.on),
            row(check('chkIdAnimSkip', 'Click, Esc, Space or Enter skips it:', true), C.anim),
            row(check('chkIdAnimAuto', 'Start the round by itself when it ends (off: press the play button):', true), C.anim),
            row(slider('sliderIdAnimSpeed', 'Speed (%):', 100, 10, 400, 1), C.anim),
            row(slider('sliderIdAnimTumble', 'Tumble time per die (ms):', 1400, 100, 5000, 50), C.anim),
            row(slider('sliderIdAnimHold', 'Hold each result (ms):', 900, 0, 5000, 50), C.anim),
            row(slider('sliderIdAnimGap', 'Pause between dice (ms):', 400, 0, 3000, 50), C.anim),
            row(slider('sliderIdAnimEnd', 'Pause after the last die (ms):', 800, 0, 5000, 50), C.anim),
            row(slider('sliderIdAnimDieSize', 'Die size (px):', 170, 40, 400, 1), C.anim),
            row(slider('sliderIdAnimBounces', 'Bounces before it settles:', 4, 1, 12, 1), C.anim),
            row(slider('sliderIdAnimBounceHeight', 'Bounce height (%):', 100, 0, 300, 5), C.anim),
            row(slider('sliderIdAnimSpin', 'Spin while tumbling (%):', 100, 0, 400, 10), C.anim),
            row(check('chkIdAnimSeats', 'Show the players and their identities under the die:', true), C.anim)
        ] },
        { name: 'Dice roll: sound', rows: [
            row(slider('sliderIdSoundVol', 'Dice volume (%):', 100, 0, 200, 1), C.anim),
            row(check('chkIdSoundVariety', 'Vary the impact sounds:', true), C.anim),
            row(slider('sliderIdSoundRateVar', 'Random playback speed variation (+/- %):', 8, 0, 50, 1), C.anim),
            row(check('chkIdSoundSecond', 'Soft rattle while the die settles:', true), C.anim)
        ] },
        { name: 'Identity: display', rows: [
            row(check('chkIdShowBadges', 'Show identity badges at the table:', true), C.on),
            row(check('chkIdShowOthers', 'Show every player\'s identity (off: only mine):', true), C.badges),
            row(check('chkIdShowDealerChip', 'Mark the dealer:', true), C.badges),
            row(slider('sliderIdBadgeSize', 'Badge size (px):', 22, 8, 80, 1), C.badges)
        ] }
    ];
    // Subgroups added by later steps (dice animation and sounds) register here before the panel is built.
    window.chromaIdentitySpec = SPEC;
    window.chromaIdentityConds = C;

    window.chromaIdentityPanel = function (h) {
        var top = h.createDevGroupElement('Identity & Dealer', 'desktop');
        document.getElementById('desktopTabContent').appendChild(top);
        var root = top.querySelector(':scope > .dev-section-content');
        var rows = [];
        SPEC.forEach(function (sub, si) {
            var content = h.addSubgroup(root, sub.name);
            var ctrls = sub.rows.filter(function (r) { return r.type !== 'note'; });
            h.addControls(ctrls.map(function (r) { var c = {}; Object.keys(r).forEach(function (k) { if (k !== 'when') c[k] = r[k]; }); return c; }), content, 'IDENTITY_' + si);
            sub.rows.forEach(function (r) {
                if (r.type === 'note') {
                    var note = document.createElement('div');
                    note.id = r.id;
                    note.className = 'dev-row';
                    note.style.cssText = 'font-size:12px;opacity:.85;padding:2px 0';
                    content.appendChild(note);
                    rows.push({ el: note, when: r.when });
                    return;
                }
                var el = document.getElementById(r.id);
                if (el) rows.push({ el: el.closest('.dev-row'), input: el, when: r.when });
            });
        });
        function g(id) {
            var el = document.getElementById(id);
            if (!el) return undefined;
            if (el.type === 'checkbox') return el.checked;
            if (el.type === 'range' || el.type === 'number') return parseFloat(el.value);
            return el.value;
        }
        var last = '';
        function refresh() {
            var sig = [];
            var states = rows.map(function (r) { var ok = !!r.when(g); sig.push(ok ? 1 : 0); return ok; });
            // Die readout: sides of the single die, from the deck's value count (3 per property in the study deck).
            var ro = document.getElementById('idDieReadout');
            if (ro) {
                var vals = 0, info = window.chromaIdentityInfo ? window.chromaIdentityInfo() : { color: 3, shape: 3, fill: 3 };
                ['Color', 'Shape', 'Fill', 'Count'].forEach(function (p) { if (g('chkIdDie' + p) !== false) vals += info[p.toLowerCase()] || 0; });
                var sides = vals * (g('sliderIdFacesPerValue') || 1) + (g('sliderIdCloverFaces') || 0);
                var txt = 'Die: ' + sides + ' sides' + ((g('sliderIdCloverFaces') || 0) ? ' (' + g('sliderIdCloverFaces') + ' Clover)' : '');
                if (ro.textContent !== txt) ro.textContent = txt;
            }
            var s = sig.join('');
            if (s === last) return;
            last = s;
            rows.forEach(function (r, i) {
                var ok = states[i];
                r.el.style.opacity = ok ? '' : '0.4';
                r.el.title = ok ? '' : 'Does not apply to the current identity settings';
                if (r.input) r.input.disabled = !ok;
            });
        }
        var panel = document.getElementById('devPanel');
        panel.addEventListener('input', refresh);
        panel.addEventListener('change', refresh);
        // Reset / Undo / Use set values without events: a light check twice a second (reads ~80 controls, no layout).
        setInterval(refresh, 500);
        setTimeout(refresh, 0);
        setTimeout(refresh, 800);
    };
})();
