/**
 * Every setting of the 3D table test page. Saved under a chromajong.* key, so it travels with the other saves.
 * Lengths are centimeters on the table (a tile is 2.5 x 3.6 x 1.8), angles are degrees.
 * min/max only size the slider: a number typed next to it can go past them, except where `floor` says a smaller value makes no sense.
 */
export interface NumDef { key: NumKey; label: string; hint?: string; min: number; max: number; step: number; def: number; unit?: string; floor?: number; whole?: boolean }
export type NumKey =
  | 'strength' | 'arc' | 'flips' | 'spin' | 'bounce' | 'tableGrip' | 'speed' | 'messy' | 'lean'
  | 'nudge' | 'hitBounce' | 'scrape' | 'landGap'
  | 'discards' | 'wallAngle' | 'wallX' | 'wallY' | 'wallAngleRandom' | 'wallShiftRandom' | 'wallTurnTime' | 'wallGap' | 'handDist' | 'exposed' | 'setGap' | 'setEdge' | 'tileSize'
  | 'handWidth' | 'handGap' | 'handBottom' | 'handTilt' | 'handLift' | 'handLight'
  | 'camHeight' | 'camTurn' | 'camDist' | 'camFov' | 'camX' | 'camZ'
  | 'lightPower' | 'lightTurn' | 'lightHeight' | 'roomLight' | 'exposure' | 'shadowDark' | 'shadowSoft'
  | 'idSides' | 'idSize' | 'idForce' | 'idRead' | 'idArt' | 'sweepHand' | 'sweepRoll' | 'sweepGlide' | 'dieFlick' | 'holdTime' | 'icWobble' | 'icWobbleTime' | 'icNear' | 'icNearTime' | 'icDrag'
  | 'tileShine' | 'tableShine' | 'artSize' | 'markEdge'
  | 'drawTime' | 'raiseTime' | 'raiseUp' | 'thinkMoves' | 'thinkTime' | 'arrangeTime' | 'turnGap'
  | 'shuffleTime' | 'shuffleForce' | 'shuffleHands' | 'shuffleCircle' | 'shuffleReach' | 'shuffleWander' | 'shuffleTosses' | 'shuffleLift' | 'shuffleFlip' | 'shuffleHeap'
  | 'dealerArt' | 'icStyle' | 'icModel' | 'icTime' | 'icStagger' | 'icLift' | 'icFlips' | 'icSink'
  | 'ic1Outer' | 'ic1Inner' | 'ic1Art' | 'ic1Turn' | 'ic2Outer' | 'ic2Inner' | 'ic2Line' | 'ic2Gap' | 'ic2Angle' | 'ic2Icon' | 'ic3Outer' | 'ic3Inner' | 'ic3Art' | 'ic3Turn'
  | 'rowTiles' | 'rowCount' | 'rowDist' | 'rowGap' | 'celSteps' | 'celDark' | 'celLine'
  | 'buildTime' | 'liftTime' | 'dealGap' | 'drawMix' | 'diceSize' | 'dieBorder' | 'diceForce' | 'dicePause' | 'countTime' | 'breakGap' | 'claimPause' | 'claimTime' | 'openTime' | 'showSize' | 'roundTurns' | 'winner';
export type BoolKey = 'drawDealer' | 'idDice' | 'propDice' | 'diceColor' | 'sound' | 'othersPlay' | 'marks' | 'faceYou' | 'shadows' | 'showWin' | 'rows' | 'cel' | 'icFaceYou' | 'icClear' | 'ic1Flip' | 'ic2Flip' | 'ic3Flip' | 'camLimit' | 'fps' | 'play' | 'hk' | 'sc';
export type ColorKey = 'colFelt' | 'colEdge' | 'colBack' | 'colFront' | 'colRoom' | 'colLine';
export type Settings = Record<NumKey, number> & Record<BoolKey, boolean> & Record<ColorKey, string> & { deckId: string; /** The size of the tiles: a layer name of the tile file. */ tileType: string };

export interface Group { id: string; title: string; /** Shown only while this number has this value. */ when?: [NumKey, number]; picks?: Array<{ key: NumKey; label: string; options: string[] }>; nums: NumDef[]; bools?: Array<{ key: BoolKey; label: string }>; colors?: Array<{ key: ColorKey; label: string }> }

const n = (key: NumKey, label: string, min: number, max: number, step: number, def: number, extra: Partial<NumDef> = {}): NumDef => ({ key, label, min, max, step, def, ...extra });

export const GROUPS: Group[] = [
  {
    id: 'rows', title: 'Discards per player',
    bools: [{ key: 'rows', label: 'Discards in rows in front of each player' }],
    nums: [
      n('rowTiles', 'Tiles per row', 1, 15, 1, 6, { floor: 1, whole: true }),
      n('rowCount', 'Rows', 1, 6, 1, 3, { floor: 1, whole: true, hint: 'When they are full, the last row grows on to the right' }),
      n('rowDist', 'Distance from the player’s wall', -5, 20, 0.1, 2.2, { unit: 'cm' }),
      n('rowGap', 'Gap between the tiles', 0, 3, 0.01, 0.12, { unit: 'cm' }),
    ],
  },
  {
    id: 'cel', title: 'Cel shading',
    bools: [{ key: 'cel', label: 'Cel shaded' }],
    nums: [
      n('celSteps', 'Shading steps', 1, 10, 1, 3, { floor: 1, whole: true, hint: '1 = no shading at all' }),
      n('celDark', 'Darkness of the darkest step', 0, 100, 1, 45, { unit: '%', floor: 0 }),
      n('celLine', 'Outline thickness', 0, 8, 0.1, 1.5, { unit: 'px', floor: 0 }),
    ],
    colors: [{ key: 'colLine', label: 'Outline color' }],
  },
  {
    id: 'chips', title: 'Identity chips',
    picks: [{ key: 'icModel', label: 'Chip model', options: ['1: Flat, 25.4 × 6.35 mm', '2: Rounded, 25.7 × 6.35 mm'] }, { key: 'icStyle', label: 'The chips show', options: ['1: Special icon', '2: Color and fill', '3: Icon, color and fill'] }],
    bools: [{ key: 'icFaceYou', label: 'All chips upright for you' }, { key: 'icClear', label: 'Your hand never covers a chip' }],
    nums: [
      n('icTime', 'Time to reach a hole', 0, 5, 0.05, 1.1, { unit: 's', floor: 0 }),
      n('icStagger', 'Pause between two chips', 0, 3, 0.01, 0.3, { unit: 's', floor: 0 }),
      n('icLift', 'How high they jump', 0, 40, 0.5, 7, { unit: 'cm', floor: 0 }),
      n('icFlips', 'Flips on the way', 0, 5, 1, 1, { floor: 0, whole: true }),
      n('icWobble', 'A chip you click: wobble', 0, 40, 0.5, 11, { unit: '°', floor: 0 }),
      n('icWobbleTime', 'A chip you click: time', 0.1, 5, 0.05, 1.1, { unit: 's', floor: 0.05 }),
      n('icSink', 'How deep they sit', -3, 6, 0.1, 0, { unit: 'mm', hint: '0 = as in your model' }),
    ],
  },
  {
    id: 'closeup', title: 'Holding something to look at it',
    nums: [
      n('icNear', 'Largest size', 5, 90, 1, 42, { unit: '%', floor: 2, hint: 'Share of the window height. It is shown beside the game, so it gets smaller when there is less room' }),
      n('holdTime', 'How long to hold', 0.05, 1, 0.01, 0.25, { unit: 's', floor: 0, hint: 'Hold a chip, a die or an exposed set to look at it; hold the empty table to sweep the dice' }),
      n('icNearTime', 'Time to come and go', 0, 2, 0.01, 0.32, { unit: 's', floor: 0 }),
      n('icDrag', 'Turning', 10, 300, 1, 100, { unit: '%', floor: 1, hint: 'How far it turns when you drag' }),
    ],
  },
  {
    id: 'iddice', title: 'Identity dice',
    picks: [{ key: 'idSides', label: 'Their die has', options: ['10 sides: 1 Clover', '12 sides: 3 Clovers'] }],
    // Only one of the two can be on: Table3DPage switches the other off.
    bools: [{ key: 'propDice', label: 'The color, shape and fill dice also set the identities: the dealer is Clover, the others get what was rolled' }, { key: 'idDice', label: 'Everyone rolls for the value on their chip' }],
    nums: [
      n('idSize', 'Size', 1, 10, 0.1, 4.6, { unit: 'cm', floor: 0.5 }),
      n('idArt', 'Picture size', 30, 130, 1, 100, { unit: '%', floor: 10, hint: '100 = as large as fits on a side' }),
      n('idForce', 'Throw strength', 10, 400, 1, 200, { unit: 'cm/s', floor: 5 }),
      n('idRead', 'Time to read them', 0, 10, 0.05, 1.6, { unit: 's', floor: 0 }),
    ],
  },
  {
    id: 'ic1', title: 'Chip style 1: special icon', when: ['icStyle', 1],
    bools: [{ key: 'ic1Flip', label: 'Flip the border colors' }],
    nums: [
      n('ic1Outer', 'Outer border', 0, 12, 0.1, 2.4, { unit: 'mm', floor: 0 }),
      n('ic1Inner', 'Inner border', 0, 12, 0.1, 1.2, { unit: 'mm', floor: 0, hint: 'Always stays thinner than the outer one' }),
      n('ic1Art', 'Icon size', 10, 200, 1, 100, { unit: '%', floor: 1 }),
      n('ic1Turn', 'Icon turn', -180, 180, 1, 0, { unit: '°' }),
    ],
  },
  {
    id: 'ic2', title: 'Chip style 2: color and fill', when: ['icStyle', 2],
    bools: [{ key: 'ic2Flip', label: 'Flip the border colors' }],
    nums: [
      n('ic2Outer', 'Outer border', 0, 12, 0.1, 2.8, { unit: 'mm', floor: 0 }),
      n('ic2Inner', 'Inner border', 0, 12, 0.1, 1.4, { unit: 'mm', floor: 0, hint: 'Always stays thinner than the outer one. Fill has none' }),
      n('ic2Line', 'Hatch: line width', 0.1, 8, 0.1, 1.6, { unit: 'mm', floor: 0.05 }),
      n('ic2Gap', 'Hatch: gap', 0.1, 8, 0.1, 1.6, { unit: 'mm', floor: 0 }),
      n('ic2Angle', 'Hatch: angle', -90, 90, 1, 45, { unit: '°' }),
      n('ic2Icon', 'Dealer icon size', 10, 200, 1, 100, { unit: '%', floor: 1, hint: 'The dealer chip has no color and fill of its own to show' }),
    ],
  },
  {
    id: 'ic3', title: 'Chip style 3: icon, color and fill', when: ['icStyle', 3],
    bools: [{ key: 'ic3Flip', label: 'Flip the border colors' }],
    nums: [
      n('ic3Outer', 'Outer border', 0, 12, 0.1, 2.2, { unit: 'mm', floor: 0 }),
      n('ic3Inner', 'Inner border', 0, 12, 0.1, 1.1, { unit: 'mm', floor: 0, hint: 'Always stays thinner than the outer one' }),
      n('ic3Art', 'Picture size', 30, 200, 1, 100, { unit: '%', floor: 1 }),
      n('ic3Turn', 'Picture turn', -180, 180, 1, 0, { unit: '°' }),
    ],
  },
  {
    id: 'shuffle', title: 'Shuffle',
    nums: [
      n('shuffleTime', 'Shuffle: length', 0, 20, 0.1, 7, { unit: 's', floor: 0 }),
      n('shuffleHands', 'Number of hands', 0, 16, 1, 8, { floor: 0, whole: true }),
      n('shuffleForce', 'Hand speed', 0, 300, 1, 110, { unit: 'cm/s', floor: 0 }),
      n('shuffleCircle', 'Circle size', 1, 30, 0.5, 10, { unit: 'cm', floor: 0.5, hint: 'Radius of the circles the hands make' }),
      n('shuffleReach', 'Hand size', 1, 20, 0.5, 7, { unit: 'cm', floor: 0.5, hint: 'How far around its middle a hand moves tiles' }),
      n('shuffleWander', 'Wandering over the heap', 0, 200, 1, 100, { unit: '%', floor: 0, hint: '0 = all hands stay in the middle' }),
      n('shuffleTosses', 'How often tiles are tossed up', 0, 6, 0.05, 0.6, { unit: '/s', floor: 0, hint: 'For each tile under a hand' }),
      n('shuffleLift', 'How high they are tossed', 0, 200, 1, 62, { unit: 'cm/s', floor: 0 }),
      n('shuffleFlip', 'How much they flip', 0, 400, 1, 100, { unit: '%', floor: 0 }),
      n('shuffleHeap', 'Size of the heap', 30, 200, 1, 100, { unit: '%', floor: 10, hint: 'Smaller = more tiles on top of each other' }),
    ],
  },
  {
    id: 'round', title: 'Round',
    picks: [{ key: 'dealerArt', label: 'Dealer die', options: ['1: Colors', '2: Colors and shapes', '3: Colors, shapes and fills', '4: Colors and specials', '5: Colors, specials and fills'] }],
    nums: [
      n('speed', 'Animation speed', 5, 300, 1, 100, { unit: '%', floor: 1, hint: 'Everything at once, like slow motion' }),
      n('roundTurns', 'Turns before someone wins', 1, 30, 1, 10, { floor: 1, whole: true }),
      n('buildTime', 'Walls: time to lay the rows', 0, 10, 0.1, 2.6, { unit: 's', floor: 0 }),
      n('liftTime', 'Walls: time to lift the top row', 0, 3, 0.01, 0.55, { unit: 's', floor: 0 }),
      n('wallTurnTime', 'Time to angle and shift the walls', 0, 5, 0.05, 0.6, { unit: 's', floor: 0, hint: 'Once the walls are complete' }),
      n('drawMix', 'First dealer: time to mix the four tiles', 0, 20, 0.1, 2, { unit: 's', floor: 0 }),
      n('diceSize', 'Dice: size', 0.5, 6, 0.1, 2.4, { unit: 'cm', floor: 0.2 }),
      n('dieBorder', 'Dice: white border around the colors', 0, 40, 0.5, 6, { unit: '%', floor: 0, hint: 'On the color die and the dealer die. 0 = the color fills the whole side' }),
      n('diceForce', 'Dice: throw strength', 10, 300, 1, 95, { unit: 'cm/s', floor: 5 }),
      n('dicePause', 'Dice: time to read them', 0, 5, 0.05, 1, { unit: 's', floor: 0 }),
      n('sweepHand', 'Sweeping dice: size of your hand', 0.5, 15, 0.1, 3.4, { unit: 'cm', floor: 0.1, hint: 'Hold the empty table until the ring appears, then drag through the dice: every die inside the ring is taken along' }),
      n('sweepGlide', 'Sweeping dice: how far they go on', 20, 600, 5, 200, { unit: '%', floor: 5, hint: 'After you let go. 100 = as at first, 200 = twice as far' }),
      n('dieFlick', 'Clicking a die: flick', 0, 150, 1, 38, { unit: 'cm/s', floor: 0 }),
      n('sweepRoll', 'Sweeping dice: tumbling', 0, 100, 1, 45, { unit: '%', floor: 0, hint: '0 = they only slide, 100 = they roll over all the time' }),
      n('countTime', 'Dice: counting the stacks', 0, 0.6, 0.01, 0.09, { unit: 's', floor: 0, hint: 'Per stack' }),
      n('breakGap', 'Gap where the wall breaks', 0, 3, 0.05, 0.8, { unit: 'cm', floor: 0 }),
      n('dealGap', 'Deal: pause between players', 0, 2, 0.01, 0.2, { unit: 's', floor: 0 }),
      n('drawTime', 'Draw: time', 0, 2, 0.01, 0.5, { unit: 's', floor: 0 }),
      n('arrangeTime', 'Rearranging a hand: time', 0, 3, 0.01, 0.35, { unit: 's', floor: 0, hint: 'Gameplay mode: how long the others take to move a tile to another place in their hand. 0 = they leave their tiles as drawn' }),
      n('raiseTime', 'Raise before discarding: time', 0, 3, 0.01, 0.6, { unit: 's', floor: 0, hint: 'The others raise the tile this long before they throw it. 0 = not at all' }),
      n('raiseUp', 'Raise before discarding: height', 0, 4, 0.05, 1.2, { unit: 'cm', floor: 0, hint: 'In the hands of the others' }),
      n('thinkMoves', 'AI players think: tiles moved', 0, 20, 1, 3, { floor: 0, whole: true, hint: 'How many tiles each of them moves to another place before raising the first one' }),
      n('thinkTime', 'AI players think: time per raised tile', 0, 5, 0.05, 0.9, { unit: 's', floor: 0, hint: 'On average; each player has an own pace' }),
      n('claimPause', 'Claim: pause before it', 0, 3, 0.05, 0.45, { unit: 's', floor: 0 }),
      n('claimTime', 'Claim: time', 0, 3, 0.01, 0.55, { unit: 's', floor: 0 }),
      n('openTime', 'Win: time to open the hand', 0, 3, 0.01, 0.6, { unit: 's', floor: 0 }),
      n('showSize', 'Win: size of the shown hand', 20, 100, 1, 78, { unit: '%', floor: 5, hint: 'Share of the window width' }),
      n('turnGap', 'Pause between turns', 0, 4, 0.05, 0.5, { unit: 's', floor: 0 }),
    ],
    bools: [
      { key: 'drawDealer', label: 'Draw for the first dealer: one of each special lies face down, everyone takes one, the Clover deals (from the next game on)' }, { key: 'diceColor', label: 'The fill and shape dice take the color rolled (off = black and white)' },
      { key: 'sound', label: 'Sounds' },
      { key: 'othersPlay', label: 'The others play after your discard' },
      { key: 'showWin', label: 'Show the winning hand up close' },
    ],
  },
  {
    id: 'throw', title: 'Throw',
    nums: [
      n('strength', 'Throw strength', 0, 200, 1, 62, { unit: 'cm/s', floor: 0, hint: 'How fast the tile slides after it lands' }),
      n('arc', 'Throw height', 0, 60, 0.5, 9, { unit: 'cm', floor: 0, hint: 'How high the tile rises above the walls or above where it starts' }),
      n('flips', 'Flips in the air', 0, 5, 0.5, 1, { hint: 'A half flip starts it face down' }),
      n('spin', 'Spin', -20, 20, 0.5, 5, { hint: 'How fast it turns like a frisbee' }),
      n('bounce', 'Bounce on the table', 0, 0.9, 0.01, 0.22, { floor: 0 }),
      n('tableGrip', 'Table grip', 0.05, 1.5, 0.01, 0.42, { floor: 0.01, hint: 'Low = slides far, high = stops at once' }),
      n('messy', 'Messy angle', 0, 180, 1, 22, { unit: '°', floor: 0, hint: 'How crooked a tile may land' }),
      n('lean', 'Stay on the thrower’s side', 0, 100, 1, 60, { unit: '%', floor: 0 }),
    ],
    bools: [{ key: 'faceYou', label: 'Thrown tiles land upright for you' }],
  },
  {
    id: 'nudge', title: 'Nudge',
    nums: [
      n('nudge', 'Nudge', 0, 300, 1, 70, { unit: '%', floor: 0, hint: '0 = other tiles never move, 100 = they weigh the same as the thrown tile' }),
      n('hitBounce', 'Bounce off other tiles', 0, 1, 0.01, 0.25, { floor: 0 }),
      n('scrape', 'Turn from off-center hits', 0, 1, 0.01, 0.3, { floor: 0, hint: 'Friction between tiles that touch' }),
      n('landGap', 'Room between discards', 0, 5, 0.1, 1, { unit: 'cm', floor: 0, hint: 'Throws aim for spots with this much room' }),
    ],
  },
  {
    id: 'camera', title: 'Camera',
    bools: [{ key: 'camLimit', label: 'Limit orbit and pan, so the others’ tiles stay hidden' }, { key: 'fps', label: 'Show the frame rate' }],
    nums: [
      n('camHeight', 'Camera angle', 5, 90, 0.5, 54, { unit: '°', hint: '90 = straight down' }),
      n('camTurn', 'Turn around the table', -180, 180, 1, 0, { unit: '°' }),
      n('camDist', 'Distance', 30, 250, 1, 124, { unit: 'cm', floor: 5 }),
      n('camFov', 'Lens', 10, 90, 1, 36, { unit: '°', floor: 2, hint: 'Small = flat like a photo from far away, large = strong perspective' }),
      n('camX', 'Look left / right', -45, 45, 0.5, 0, { unit: 'cm' }),
      n('camZ', 'Look far / near', -45, 45, 0.5, 4, { unit: 'cm' }),
    ],
  },
  {
    id: 'light', title: 'Light',
    nums: [
      n('lightPower', 'Lamp', 0, 8, 0.05, 2.3, { floor: 0 }),
      n('lightTurn', 'Lamp direction', -180, 180, 1, -38, { unit: '°' }),
      n('lightHeight', 'Lamp height', 10, 90, 1, 58, { unit: '°' }),
      n('roomLight', 'Room light', 0, 3, 0.01, 0.62, { floor: 0 }),
      n('exposure', 'Overall brightness', 0.1, 3, 0.01, 1, { floor: 0 }),
      n('shadowDark', 'Shadow darkness', 0, 1, 0.01, 0.85, { floor: 0 }),
      n('shadowSoft', 'Shadow softness', 0, 15, 0.1, 3, { floor: 0 }),
    ],
    bools: [{ key: 'shadows', label: 'Shadows' }],
  },
  {
    id: 'hand', title: 'Your hand',
    nums: [
      n('handWidth', 'Hand size', 20, 100, 1, 66, { unit: '%', floor: 5, hint: 'Share of the window width a full hand takes' }),
      n('handGap', 'Gap between tiles', 0, 1.5, 0.01, 0.1, { unit: 'cm' }),
      n('handBottom', 'Distance from the bottom', -10, 50, 0.5, 7, { unit: '%' }),
      n('handTilt', 'Lean', -60, 60, 1, -6, { unit: '°' }),
      n('handLift', 'Lift under the mouse', 0, 2, 0.05, 0.4, { unit: 'cm' }),
      n('handLight', 'Hand brightness', 0, 4, 0.05, 1, { floor: 0 }),
    ],
  },
  {
    id: 'table', title: 'Table and wall',
    nums: [
      n('discards', 'Discards after a deal', 0, 68, 1, 16, { floor: 0, whole: true, hint: 'Used for a new table' }),
      n('exposed', 'Exposed sets per player', 0, 4, 1, 0, { floor: 0, whole: true, hint: 'Used for a new table' }),
      n('setGap', 'Gap between exposed sets', 0, 5, 0.05, 0.6, { unit: 'cm' }),
      n('setEdge', 'Exposed sets: distance from the rim', 0, 15, 0.1, 0, { unit: 'cm' }),
      n('wallAngle', 'Wall angle', -45, 45, 0.1, 0, { unit: '°', hint: 'Every wall turns around its own middle. Above 0 its right end moves toward the middle of the table' }),
      n('wallX', 'Wall shift: left / right', -20, 20, 0.1, 0, { unit: 'cm', hint: 'As its player sees it: below 0 = left, above 0 = right' }),
      n('wallY', 'Wall shift: away / toward', -15, 15, 0.1, 0, { unit: 'cm', hint: 'Below 0 = away from its player, above 0 = toward its player' }),
      n('wallAngleRandom', 'Random angle per wall', 0, 20, 0.1, 0, { unit: '°', floor: 0, hint: 'Each wall turns up to this much more or less. New values each time walls are built' }),
      n('wallShiftRandom', 'Random shift per wall', 0, 10, 0.1, 0, { unit: 'cm', floor: 0, hint: 'Each wall moves up to this much in both directions. New values each time walls are built' }),
      n('wallGap', 'Gap between wall tiles', 0, 1, 0.01, 0.04, { unit: 'cm' }),
      n('handDist', 'Other hands: distance', 20, 45, 0.1, 30.5, { unit: 'cm' }),
      n('tileSize', 'Tile scale', 50, 150, 1, 100, { unit: '%', floor: 10, hint: '100 = the size in your model' }),
    ],
  },
  {
    id: 'looks', title: 'Materials and colors',
    nums: [
      n('artSize', 'Picture size on the tile', 40, 130, 1, 100, { unit: '%', floor: 1, hint: '100 = the whole flat part of the face' }),
      n('tileShine', 'Tile shine', 0, 100, 1, 42, { unit: '%', floor: 0 }),
      n('tableShine', 'Table shine', 0, 100, 1, 12, { unit: '%', floor: 0 }),
      n('markEdge', 'Player color edge', 0, 0.5, 0.005, 0.03, { unit: 'cm', floor: 0, hint: 'The width you see around a discard. From far away it stays one screen point wide, 0 = none' }),
    ],
    bools: [{ key: 'marks', label: 'Show who threw a tile (color edge)' }],
    colors: [
      { key: 'colFelt', label: 'Tabletop' }, { key: 'colEdge', label: 'Table edge' }, { key: 'colFront', label: 'Tile front' },
      { key: 'colBack', label: 'Tile back' }, { key: 'colRoom', label: 'Background' },
    ],
  },
];

/** Colors: an empty string means "as in the model" (or the page's own background). */
export const DEFAULTS: Settings = {
  ...(Object.fromEntries(GROUPS.flatMap((g) => g.nums.map((d) => [d.key, d.def]))) as Record<NumKey, number>),
  winner: -1, dealerArt: 2, icStyle: 1, icModel: 2, idSides: 1,
  drawDealer: false, idDice: false, propDice: false, diceColor: false, sound: true, othersPlay: true, marks: false, faceYou: true, shadows: true, showWin: true, rows: false, cel: false, icFaceYou: false, icClear: true, ic1Flip: false, ic2Flip: false, ic3Flip: false, camLimit: true, fps: false,
  play: false, // gameplay mode
  sc: false, // TEST: every set one color (deckGame singleColorSets), only meant for gameplay mode
  hk: false, // real Hong Kong Mahjong (hkMahjong.ts), only meant for gameplay mode
  colFelt: '', colEdge: '', colBack: '', colFront: '', colRoom: '', colLine: '',
  deckId: '', tileType: '25X36 - Thin',
};

const KEY = 'chromajong.table3d.v1';
/** Only what differs from the defaults is stored, so a better default later reaches everything Leis has not touched. */
export function loadSettings(): Settings {
  const out: Record<string, unknown> = { ...DEFAULTS };
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
    // Until 12-24 this was the distance from the middle of the table (22.6 = no shift).
    if (typeof v.wallDist === 'number' && v.wallY === undefined) v.wallY = Math.round((v.wallDist - 22.6) * 10) / 10;
    // Until 12-26 the color edge around discards was five times as wide, and the part that shows under the rounded tile edge (0.083) wasn't counted.
    if (typeof v.markWidth === 'number' && v.markEdge === undefined) v.markEdge = Math.round((v.markWidth + 0.083) * 200) / 1000;
    for (const k of Object.keys(DEFAULTS)) {
      const d = (DEFAULTS as Record<string, unknown>)[k];
      if (typeof v[k] === typeof d && (typeof d !== 'number' || Number.isFinite(v[k]))) out[k] = v[k];
    }
  } catch {
    // unreadable: the defaults
  }
  return out as Settings;
}
export function saveSettings(s: Settings): void {
  const diff = Object.fromEntries(Object.entries(s).filter(([k, v]) => v !== (DEFAULTS as Record<string, unknown>)[k]));
  const text = JSON.stringify(diff);
  try {
    if ((localStorage.getItem(KEY) ?? '{}') !== text) localStorage.setItem(KEY, text);
  } catch {
    // storage full: the page keeps working with the values on screen
  }
}
