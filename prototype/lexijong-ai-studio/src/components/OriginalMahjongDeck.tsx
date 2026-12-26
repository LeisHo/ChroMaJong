import { Blk, BlockHost } from './Blocks.tsx';

/**
 * Startup page panel "Original Mahjong Deck (For comparison)": the real Mahjong deck laid out like the Full deck panel, with the pictures in public/mahjong/
 * (see CREDITS.txt there). 144 tiles: 4 of each suit tile, wind and dragon, 1 of each flower and season. Pictures only; it plays no part in the game.
 */
const rowOf = (p: string, n: number) => Array.from({ length: n }, (_, i) => `${p}${i + 1}`);
const SUITS: Array<{ name: string; tiles: string[] }> = [
  { name: 'Characters', tiles: rowOf('m', 9) },
  { name: 'Dots', tiles: rowOf('p', 9) },
  { name: 'Bamboo', tiles: rowOf('s', 9) },
];
const WINDS = [['we', 'East'], ['ws', 'South'], ['ww', 'West'], ['wn', 'North']];
const DRAGONS = [['dr', 'Red'], ['dg', 'Green'], ['dw', 'White']];
const FLOWERS = [['f1', 'Plum'], ['f2', 'Orchid'], ['f3', 'Chrysanthemum'], ['f4', 'Bamboo']];
const SEASONS = [['f5', 'Spring'], ['f6', 'Summer'], ['f7', 'Autumn'], ['f8', 'Winter']];

const head = 'text-xs font-bold uppercase tracking-wide text-[#BCD6C6]';
/** Nine columns share the panel width, so the pictures shrink and grow with the panel. */
const COLS = 9;
const GAP = 6;
/** The groups with a name under each tile have 6 to a row, so the longer names fit. */
const NAMED_COLS = 6;

function Tile({ id, n, full = false }: { id: string; n: number; full?: boolean }) {
  return (
    <div className="relative w-full" style={full ? undefined : { width: `calc((100% - ${(COLS - 1) * GAP}px) / ${COLS})` }}>
      <div className="flex items-center justify-center w-full rounded-[3px] border border-black/20" style={{ aspectRatio: '3 / 4', background: '#FBF8EE' }}>
        <img src={`${import.meta.env.BASE_URL}mahjong/${id}.svg`} alt="" draggable={false} className="block" style={{ width: '80%', height: '80%', objectFit: 'contain' }} />
      </div>
      <span className="absolute top-0 right-0 translate-x-1/4 -translate-y-1/4 rounded-full bg-[#0C2A1D] text-white text-[9px] font-normal leading-none px-1 py-0.5">x{n}</span>
    </div>
  );
}

const Row = ({ ids, n }: { ids: string[]; n: number }) => (
  <div className="flex flex-wrap" style={{ gap: GAP, rowGap: GAP + 4 }}>{ids.map((id) => <Tile key={id} id={id} n={n} />)}</div>
);
const Sub = ({ children }: { children: string }) => <div className="text-[11px] font-semibold text-[#F5F0E1] pb-1">{children}</div>;
/** A named group of tiles: the name above, the tiles below, and the name of each tile under it when `names` is given. */
const Named = ({ title, items, n }: { title: string; items: string[][]; n: number }) => (
  <div>
    <Sub>{title}</Sub>
    <div className="flex flex-wrap" style={{ gap: GAP, rowGap: GAP + 4 }}>
      {items.map(([id, nm]) => (
        <div key={id} className="flex flex-col items-center" style={{ width: `calc((100% - ${(NAMED_COLS - 1) * GAP}px) / ${NAMED_COLS})` }}>
          <Tile id={id} n={n} full />
          <span className="text-[9px] leading-tight text-[#BCD6C6] pt-0.5 text-center">{nm}</span>
        </div>
      ))}
    </div>
  </div>
);

export function OriginalMahjongDeck() {
  return (
    <>
      <BlockHost panel="mahjongdeck" />
      <Blk id="mahjongdeck.title" home="mahjongdeck"><h2 className="text-sm font-bold text-[#F5F0E1]">Original Mahjong Deck (For comparison)</h2></Blk>
      <Blk id="mahjongdeck.suits" home="mahjongdeck">
        <div className={head}>Suit tiles</div>
        <div className="pt-1 space-y-2.5">
          {SUITS.map((x) => (
            <div key={x.name}>
              <Sub>{x.name}</Sub>
              <Row ids={x.tiles} n={4} />
            </div>
          ))}
        </div>
      </Blk>
      <Blk id="mahjongdeck.honors" home="mahjongdeck">
        <div className={head}>Honor tiles</div>
        <div className="pt-1 space-y-2.5">
          <Named title="Winds" items={WINDS} n={4} />
          <Named title="Dragons" items={DRAGONS} n={4} />
        </div>
      </Blk>
      <Blk id="mahjongdeck.flowers" home="mahjongdeck">
        <div className={head}>Bonus tiles (1 of each)</div>
        <div className="pt-1 space-y-2.5">
          <Named title="Flowers" items={FLOWERS} n={1} />
          <Named title="Seasons" items={SEASONS} n={1} />
        </div>
      </Blk>
    </>
  );
}
