import { SUITS, rankName } from './engine.js';

const paths = [
  '<path d="M12 1C9 5 2 9 2 14a5 5 0 0 0 9 3c0 3-1 5-3 6h8c-2-1-3-3-3-6a5 5 0 0 0 9-3C22 9 15 5 12 1Z"/>',
  '<path d="M12 22C9 18 1 13 1 7a6 6 0 0 1 11-3A6 6 0 0 1 23 7c0 6-8 11-11 15Z"/>',
  '<path d="m12 0 11 12-11 12L1 12Z"/>',
  '<path d="M11 15C8 21 1 19 1 13a5 5 0 0 1 7-5A5 5 0 1 1 16 8a5 5 0 0 1 7 5c0 6-7 8-10 2 0 4 1 6 3 8H8c2-2 3-4 3-8Z"/>',
];
export function suitIcon(suit, size = 20, className = '') {
  return `<svg class="suit-icon ${className}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${paths[suit]}</svg>`;
}
const layouts = {
  2: [[70, 52], [70, 148]],
  3: [[70, 50], [70, 100], [70, 150]],
  4: [[45, 52], [95, 52], [45, 148], [95, 148]],
  5: [[45, 52], [95, 52], [70, 100], [45, 148], [95, 148]],
  6: [[45, 50], [95, 50], [45, 100], [95, 100], [45, 150], [95, 150]],
  7: [[45, 50], [95, 50], [70, 75], [45, 100], [95, 100], [45, 150], [95, 150]],
  8: [[45, 50], [95, 50], [70, 75], [45, 100], [95, 100], [70, 125], [45, 150], [95, 150]],
  9: [[45, 46], [95, 46], [45, 82], [95, 82], [70, 100], [45, 118], [95, 118], [45, 154], [95, 154]],
  10: [[45, 46], [95, 46], [70, 64], [45, 82], [95, 82], [45, 118], [95, 118], [70, 136], [45, 154], [95, 154]],
};
function pip(suit, x, y, size = 22, rotate = false) {
  return `<g transform="translate(${x},${y}) ${rotate ? 'rotate(180)' : ''}"><svg x="${-size / 2}" y="${-size / 2}" width="${size}" height="${size}" viewBox="0 0 24 24">${paths[suit]}</svg></g>`;
}
export function cardSVG(suit, rank, className = '') {
  const color = SUITS[suit].color === 'red' ? '#b74a40' : '#1e3730';
  const label = rankName(rank);
  const corner = `<text x="17" y="26" text-anchor="middle" font-family="Georgia,serif" font-size="21" font-weight="600">${label}</text>${pip(suit, 17, 39, 13)}`;
  let center;
  if (rank === 1) {
    center = pip(suit, 70, 96, 55) + '<path d="M50 145h40" stroke="#c7b383" stroke-width="1"/><text x="70" y="159" font-size="6.5" letter-spacing="2.3" text-anchor="middle" fill="#887e67" font-family="sans-serif">LAST CALL</text>';
  } else if (rank <= 10) {
    center = layouts[rank].map(([x, y]) => pip(suit, x, y, rank >= 9 ? 20 : 23, y > 100)).join('');
  } else {
    center = `<rect x="32" y="35" width="76" height="130" rx="2" fill="#ece6d9" stroke="#c2b187" stroke-width=".8"/>
      <path d="m38 65 32-22 32 22v70l-32 22-32-22Z" fill="none" stroke="#c2b187" stroke-width=".6"/>
      <path d="m52 66-3-14 12 7 9-14 9 14 12-7-3 14Z" fill="none" stroke="${color}" stroke-width="1.3"/>
      <path d="M53 70h34M53 73h34" stroke="#b39860" stroke-width="1"/>
      <text x="70" y="118" text-anchor="middle" font-family="Georgia,serif" font-size="43">${label}</text>${pip(suit, 70, 139, 18)}
      <path d="m37 40 7 0m-7 0 0 7m66-7-7 0m7 0 0 7m-66 113h7m-7 0v-7m66 7h-7m7 0v-7" stroke="#b39860" fill="none"/>`;
  }
  return `<svg class="playing-card ${className}" viewBox="0 0 140 200" role="img" aria-label="${label} of ${SUITS[suit].name}" xmlns="http://www.w3.org/2000/svg">
    <rect x=".6" y=".6" width="138.8" height="198.8" rx="9" fill="#f9f6ed" stroke="#dfd9ca" stroke-width="1.2"/>
    <rect x="7" y="7" width="126" height="186" rx="4" fill="none" stroke="#ddd6c6" stroke-width=".6"/>
    <g fill="${color}">${corner}<g transform="rotate(180 70 100)">${corner}</g>${center}</g>
  </svg>`;
}
export function cardBack(className = '') {
  return `<svg class="playing-card card-back ${className}" viewBox="0 0 140 200" aria-hidden="true">
    <rect x=".7" y=".7" width="138.6" height="198.6" rx="9" fill="#123e31" stroke="#5c7764"/>
    <rect x="8" y="8" width="124" height="184" rx="4" fill="none" stroke="#b6a06f" stroke-width=".7"/>
    <rect x="12" y="12" width="116" height="176" rx="2" fill="none" stroke="#b6a06f" stroke-width=".4"/>
    <path d="M16 50 70 16l54 34v100l-54 34-54-34Z M20 100l50-77 50 77-50 77Z M20 100l50-47 50 47-50 47Z" stroke="#b6a06f" stroke-width=".65" fill="none" opacity=".8"/>
    <circle cx="70" cy="100" r="24" fill="#123e31" stroke="#b6a06f" stroke-width=".7"/>
    <text x="70" y="106" text-anchor="middle" fill="#d4c49f" font-family="Georgia,serif" font-size="20">LC</text>
  </svg>`;
}
