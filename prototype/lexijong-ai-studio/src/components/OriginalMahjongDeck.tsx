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
const HONORS = ['we', 'ws', 'ww', 'wn', 'dr', 'dg', 'dw'];
const FLOWERS = rowOf('f', 8);

const head = 'text-xs font-bold uppercase tracking-wide text-[#BCD6C6]';
/** Nine columns share the panel width, so the pictures shrink and grow with the panel. */
const COLS = 9;
const GAP = 6;

function Tile({ id, n }: { id: string; n: number }) {
  return (
    <div className="relative" style={{ width: `calc((100% - ${(COLS - 1) * GAP}px) / ${COLS})` }}>
      <img src={`${import.meta.env.BASE_URL}mahjong/${id}.svg`} alt="" draggable={false} className="block w-full rounded-[3px]" style={{ aspectRatio: '3 / 4', objectFit: 'contain', background: '#FBF8EE' }} />
      <span className="absolute top-0 right-0 translate-x-1/4 -translate-y-1/4 rounded-full bg-[#0C2A1D] text-white text-[9px] font-normal leading-none px-1 py-0.5">x{n}</span>
    </div>
  );
}

const Row = ({ ids, n }: { ids: string[]; n: number }) => (
  <div className="flex flex-wrap" style={{ gap: GAP, rowGap: GAP + 4 }}>{ids.map((id) => <Tile key={id} id={id} n={n} />)}</div>
);

export function OriginalMahjongDeck() {
  return (
    <>
      <BlockHost panel="mahjongdeck" />
      <Blk id="mahjongdeck.title" home="mahjongdeck"><h2 className="text-sm font-bold text-[#F5F0E1]">Original Mahjong Deck (For comparison)</h2></Blk>
      <Blk id="mahjongdeck.suits" home="mahjongdeck">
        <div className={head}>Suit tiles</div>
        <div className="pt-1 space-y-2.5">
          {SUITS.map((s) => <Row key={s.name} ids={s.tiles} n={4} />)}
        </div>
      </Blk>
      <Blk id="mahjongdeck.honors" home="mahjongdeck">
        <div className={head}>Winds and dragons</div>
        <div className="pt-1"><Row ids={HONORS} n={4} /></div>
      </Blk>
      <Blk id="mahjongdeck.flowers" home="mahjongdeck">
        <div className={head}>Flowers and seasons</div>
        <div className="pt-1"><Row ids={FLOWERS} n={1} /></div>
      </Blk>
    </>
  );
}
