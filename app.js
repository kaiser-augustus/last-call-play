import { SUITS, SHAKE_COST, CLOSING_FEE, closingPayout, PASS_ACTION, rankName, currentPlayer, closedCount, createGame, legalActions, applyAction, publicView, chooseBotAction, seededRandom, restoreGame } from './engine.js';
import { cardSVG, cardBack, suitIcon } from './cards.js';
import { mountRecap } from './recap.js';

const root = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const announcer = document.querySelector('#announcer');
const SAVE_KEY = 'last-call.table.v2'; // Retain the key so existing tables migrate in place.
const escape = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const coin = '<span class="coin" aria-hidden="true">C</span>';
const coinAmount = amount => `${amount} ${amount === 1 ? 'coin' : 'coins'}`;
const icon = (name, size = 18) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${{
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.4 9a2.7 2.7 0 0 1 5.2 1c0 2-2.6 2-2.6 4m0 3h.01"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  play: '<path d="m8 5 11 7-11 7Z"/>',
  settings: '<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3" fill="#123027"/><circle cx="15" cy="17" r="3" fill="#123027"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  trophy: '<path d="M8 3h8v8a4 4 0 0 1-8 0ZM8 5H4v3a4 4 0 0 0 4 4m8-7h4v3a4 4 0 0 1-4 4m-4 3v5m-4 1h8"/>',
}[name]}</svg>`;

const defaultSeats = [
  { id: 'p0', name: 'You', controller: 'human', difficulty: 'tactical' },
  { id: 'p1', name: 'Mira', controller: 'bot', difficulty: 'tactical' },
  { id: 'p2', name: 'Theo', controller: 'bot', difficulty: 'tactical' },
  { id: 'p3', name: 'June', controller: 'bot', difficulty: 'tactical' },
  { id: 'p4', name: 'Robin', controller: 'bot', difficulty: 'tactical' },
];
let config = { seats: structuredClone(defaultSeats.slice(0, 3)), pace: 1300 };
let game = null, selected = null, paused = false, botTimer = null, botWorker = null, resultTimer = null;
const saleRanks = new Set();
let shakeConfirmSuit = null;
let dialogMode = null, draft = null, storageOK = true, lockUntil = 0, recentSuit = null;
let resumeNotice = false;

try {
  const saved = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
  if (saved?.game) {
    game = restoreGame(saved.game);
    config = {
      seats: game.players.map(p => ({ id: p.id, name: p.name, controller: p.controller, difficulty: p.difficulty })),
      pace: [600, 1300, 2000].includes(saved.config?.pace) ? saved.config.pace : 1300,
    };
    paused = !game.over && (saved.paused || currentPlayer(game).controller === 'bot');
    resumeNotice = !game.over;
  }
} catch { /* Invalid or unavailable local storage should never block a fresh table. */ }

const preview = createGame(config.seats, 732912, false);
[[5, 9], [12, 4], [1, 11], [8, 3]].forEach(([a, b], s) => {
  preview.markets[s] = [a, b, ...preview.markets[s].filter(r => r !== a && r !== b)];
});

function save() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify({ game, config, paused })); storageOK = true; }
  catch { storageOK = false; }
}
function announce(message) { announcer.textContent = message; }
function state() { return game || preview; }
function focusedPlayer() {
  const s = state(), active = currentPlayer(s);
  return active.controller === 'human' ? active : s.players.find(p => p.controller === 'human') || active;
}
function isHumanTurn() { return game && !game.over && !paused && currentPlayer(game).controller === 'human'; }
function playerName(id, s = state()) { return s.players.find(p => p.id === id)?.name || 'Player'; }
function eventHTML(event, details = false) {
  const name = `<strong>${escape(playerName(event.playerId))}</strong>`;
  const suit = SUITS[event.suit]?.name;
  if (event.kind === 'sell') {
    const count = event.quantity;
    const total = `<strong class="sale-amount">${coinAmount(count * event.price)}</strong>`;
    const unitPrice = details && count > 1 ? ` (${coinAmount(event.price)} each)` : '';
    return `${name} sold ${count} ${count === 1 ? 'share' : 'shares'} in ${suit} for ${total}${unitPrice}.`;
  }
  if (details && event.kind === 'buy') {
    const count = event.quantity;
    const price = `<strong>${event.price}</strong> ${event.price === 1 ? 'coin' : 'coins'}`;
    return `${name} bought ${count} ${count === 1 ? 'share' : 'shares'} in ${suit} at ${price}${count > 1 ? ` each (${count * event.price} total)` : ''}.`;
  }
  if (event.kind === 'buy') return `${name} bought ${suit} for <strong>${event.price}</strong>.`;
  if (event.kind === 'shake') return `${name} ${event.fee ? `paid <strong>${event.fee}</strong> to shake up` : 'shook up'} ${suit}.${event.choosing ? ' Choosing the new price.' : event.nextPrice ? ` Now <strong>${event.nextPrice}</strong>.` : ''}`;
  if (event.kind === 'arrange') return `${name} set ${suit} to <strong>${event.now}</strong>, with <strong>${event.next}</strong> next.`;
  if (event.kind === 'pass') return `${name} passed. <strong>${event.streak} / ${state().players.length}</strong> in a row.`;
  if (event.kind === 'advance') return `<strong>Everyone passed.</strong> All open markets advanced.${details ? ' ' + event.moves.map(m => `${SUITS[m.suit].name}: ${m.to === null ? 'closed' : m.to}`).join('; ') + '.' : ''}`;
  if (event.kind === 'close') return `<strong>${suit} closed at ${event.price}.</strong> Closing payout was ${coinAmount(event.payoutPrice ?? event.price)} per share.${details ? payoutText(event.payouts) : ''}`;
  return `<strong>The market is closed.</strong>${details ? payoutText(event.payouts) : ' All shares settled.'}`;
}
function payoutText(payouts) {
  return payouts.length ? ' ' + payouts.map(p => `${escape(playerName(p.playerId))} received ${p.amount}`).join('; ') + '.' : ' No shares remained to settle.';
}

function marketHTML(market, suit) {
  const { name, color } = SUITS[suit];
  const count = market.length;
  const active = game?.pendingShake ? game.pendingShake.suit === suit : selected === suit;
  const choosing = game?.pendingShake?.suit === suit;
  const lastClose = count ? null : state().log.findLast(event => event.kind === 'close' && event.suit === suit);
  // Older tables paid the full quote on closures already recorded in their ledger.
  const payout = count ? closingPayout(market[0]) : lastClose?.payoutPrice ?? state().closingPrices[suit];
  const prices = choosing ? `Choosing the order of prices ${market[0]} and ${market[1]}` : count ? `Current price ${market[0]}, ${count > 1 ? `next price ${market[1]}` : `last card, unsold shares pay ${coinAmount(payout)} each`}, ${count} cards left` : `closed at ${state().closingPrices[suit]}, payout ${coinAmount(payout)} per share`;
  return `<button id="market-${suit}" class="market ${active ? 'selected' : ''} ${!count ? 'closed' : ''} ${recentSuit === suit || (Array.isArray(recentSuit) && recentSuit.includes(suit)) ? 'last-action' : ''}" data-market="${suit}" aria-pressed="${active}" aria-label="${name}. ${prices}. ${game && !game.over && count ? 'Select market.' : ''}" ${!count || !game || game.over ? 'disabled' : ''}>
    <div class="market-top"><span class="market-name ${color}">${suitIcon(suit)}${name}</span><span class="market-count ${count <= 3 && count ? 'near-close' : ''}">${choosing ? 'Arranging' : count ? `${count} left` : 'Closed'}</span></div>
    <div class="card-stage">${count ? `${count > 2 ? cardBack('deck-shadow') : ''}${count > 1 ? cardSVG(suit, market[1], 'next-card') : ''}${cardSVG(suit, market[0], 'current-card')}` : `<div class="closed-emblem">${suitIcon(suit, 30)}<span>Settled</span></div>`}</div>
    ${count ? `<div class="price-row"><span class="price-block"><span class="price-label">${choosing ? 'Option 1' : 'Now'}</span><span class="price">${coin}${market[0]}</span></span>${count > 1 ? `<span class="price-block next-price"><span class="price-label">${choosing ? 'Option 2' : 'Next'}</span><span class="price">${coin}${market[1]}</span></span>` : `<span class="last-label">At close<br><strong>${coinAmount(payout)}</strong></span>`}</div>` : `<div class="closed-foot">Paid ${coinAmount(payout)} per share</div>`}
    <div class="remaining-strip" aria-hidden="true">${Array.from({ length: 13 }, (_, i) => `<i class="${i < count ? 'live' : ''}"></i>`).join('')}</div>
  </button>`;
}

function playerHTML(player, index) {
  const active = game && !game.over && currentPlayer(game).id === player.id;
  const kind = player.controller === 'bot' ? `${player.difficulty === 'relaxed' ? 'Relaxed' : 'Tactical'} bot` : player.name === 'You' ? 'Your seat' : 'Human player';
  return `<div class="player ${active ? 'active' : ''}" ${active ? 'aria-current="true"' : ''}>
    <span class="avatar" aria-hidden="true">${escape(player.name[0] || '?')}</span>
    <div><div class="player-name">${escape(player.name)}</div><div class="player-kind">${active && !paused ? player.controller === 'human' ? 'To play' : 'Thinking…' : kind}</div>
      <div class="mini-holdings" aria-label="${player.holdings.length} shares">${player.holdings.map(c => `<span class="share-chip ${SUITS[c.suit].color}" title="${rankName(c.rank)} of ${SUITS[c.suit].name}; bought for ${c.rank}">${rankName(c.rank)}${SUITS[c.suit].symbol}</span>`).join('')}${Array.from({ length: 3 - player.holdings.length }, () => '<span class="share-chip empty" aria-hidden="true"></span>').join('')}</div>
    </div><span class="player-cash" aria-label="${player.cash} coins">${coin}${player.cash}</span>
  </div>`;
}

function portfolioHTML() {
  const player = focusedPlayer();
  const yours = player.name === 'You';
  const canSelect = isHumanTurn() && !game.pendingShake;
  const heading = yours ? 'Your holdings' : `${escape(player.name)}’s holdings`;
  const lastAction = game?.log.findLast(event => event.playerId != null);
  let note = '';
  if (lastAction?.kind === 'sell' && !saleRanks.size) {
    note = `<p class="sale-receipt">${eventHTML(lastAction)}</p>`;
  } else if (!canSelect) {
    note = `<p class="portfolio-note">${game?.over ? 'All shares have been settled.' : !player.holdings.length ? 'A good position starts with one card.' : 'Each share sells at its suit’s current price.'}</p>`;
  }
  return `<section class="portfolio" aria-label="${heading}">${canSelect ? tradeContextHTML() : ''}<div class="desk-heading"><h3>${heading}</h3><span class="capacity">${player.holdings.length} / 3 shares</span></div>
    <div class="holdings">${player.holdings.map(card => {
      const pricePending = game?.pendingShake?.suit === card.suit;
      const price = coinAmount(state().markets[card.suit][0] ?? 0);
      const quote = pricePending ? 'Price pending' : `Sells for ${price}`;
      const marked = selected === card.suit && saleRanks.has(card.rank);
      return `<button id="holding-${card.suit}-${card.rank}" class="holding" data-action="select-holding" data-suit="${card.suit}" data-rank="${card.rank}" aria-pressed="${marked}" ${canSelect ? '' : 'disabled'} aria-label="${rankName(card.rank)} of ${SUITS[card.suit].name}. ${quote}. Paid ${coinAmount(card.rank)}.">${cardSVG(card.suit, card.rank)}${marked ? `<span class="holding-check" aria-hidden="true">${icon('check', 13)}</span>` : ''}<span class="holding-meta">${pricePending ? 'Price pending' : `Sells for<strong>${price}</strong>`}<span>Paid ${card.rank}</span></span></button>`;
    }).join('')}${Array.from({ length: 3 - player.holdings.length }, () => `<div class="holding-slot" aria-hidden="true">${suitIcon(0, 20)}</div>`).join('')}</div>
    ${note}
  </section>`;
}

function selectedSaleTotal() {
  return coinAmount(saleRanks.size * game.markets[selected][0]);
}

function tradeContextHTML() {
  const player = currentPlayer(game);
  const turn = player.name === 'You' ? 'Your turn' : `${escape(player.name)}’s turn`;
  let quote = '';
  if (selected !== null) {
    const market = game.markets[selected];
    const next = market.length > 1 ? `${market[1]} next` : 'Last card';
    quote = `<span class="desk-market"><strong>${SUITS[selected].name}</strong> · ${market[0]} now · ${next}</span>`;
  }
  return `<div class="trade-context"><span class="action-eyebrow"><span class="turn-dot"></span>${turn} · ${coinAmount(player.cash)}</span>${quote}</div>`;
}

function saleQuoteHTML() {
  const count = saleRanks.size;
  if (!count) return '<div id="sale-quote" class="sale-quote empty">Select cards of one suit to see your sale total.</div>';
  return `<div id="sale-quote" class="sale-quote">
    <span class="sale-order"><strong>${count} ${count === 1 ? 'card' : 'cards'} selected</strong><span>${SUITS[selected].name} · ${coinAmount(game.markets[selected][0])} per card</span></span>
    <span class="sale-total"><span>You receive</span><strong>${selectedSaleTotal()}</strong></span>
  </div>`;
}

function shakeDescription(market) {
  const fee = `Pay ${coinAmount(SHAKE_COST)} to discard the current price.`;
  if (market?.length === 1) return `${fee} This closes ${SUITS[selected].name}${closedCount(game) === 2 ? ' and ends the game' : ''}. Unsold shares pay ${coinAmount(closingPayout(market[0]))} each.`;
  if (market?.length === 2) return `${fee} The last card becomes the new price automatically.`;
  return `${fee} Reveal one more card, then choose which of the next two cards becomes the new price.`;
}

function tradeControlsHTML() {
  if (game.pendingShake) return '';
  const human = isHumanTurn();
  const player = currentPlayer(game);
  const market = game.markets[selected];
  const actions = legalActions(game);
  const canBuy = actions.some(a => a.kind === 'buy' && (selected === null || a.suit === selected));
  const canSell = human && saleRanks.size > 0;
  const canShake = player.cash >= SHAKE_COST;
  const confirming = selected !== null && shakeConfirmSuit === selected;
  const buyHint = player.holdings.length >= 3 ? 'Holdings full' : !canBuy ? 'Not enough cash' : market ? `Pay ${coinAmount(market[0])}` : 'Choose a market';
  const sellHint = canSell ? 'Confirm sale' : 'Select cards to sell';
  const shakeHint = confirming ? 'Press again to confirm' : `${canShake ? 'Pay' : 'Need'} ${coinAmount(SHAKE_COST)}`;
  const opensPicker = selected === null ? 'aria-haspopup="dialog"' : '';
  const closing = human && market?.length === 1 ? `<p class="closing-note">This trade closes ${SUITS[selected].name}${closedCount(game) === 2 ? ' and ends the game' : ''}. Sell for ${coinAmount(market[0])} per share. Unsold shares pay ${coinAmount(closingPayout(market[0]))} each.</p>` : '';
  return `${closing}${human ? saleQuoteHTML() : ''}
    <div class="actions${canSell ? ' has-sale' : ''}">
      <button id="buy-button" class="trade-button buy" data-action="buy" ${opensPicker} ${human && canBuy ? '' : 'disabled'}><strong>Buy</strong><span>${buyHint}</span></button>
      <button id="sell-button" class="trade-button sell" data-action="sell" ${canSell ? 'aria-describedby="sale-quote"' : 'disabled'}><strong>Sell</strong><span>${sellHint}</span></button>
      <div class="shake-control${confirming ? ' confirming' : ''}"><button id="shake-button" class="trade-button" data-action="shake" aria-describedby="shake-tip" ${opensPicker} ${human && canShake ? '' : 'disabled'}><strong>${confirming ? 'Shake Up?' : 'Shake Up'}</strong><span>${shakeHint}</span></button>
        <span id="shake-tip" class="shake-tip" role="tooltip">${shakeDescription(market)}</span></div>
    </div>${passControlsHTML()}`;
}

function actionHTML() {
  if (!game) return `<section class="action-panel"><div class="action-eyebrow">2–5 players · one deck</div><h3>Take your seat.</h3><p class="action-description">Buy low, read the table, and take your profit.<br>Start with two bots, or invite someone to play here.</p><div class="lobby-actions"><button class="button primary" data-action="start">Deal me in</button><button class="button ghost" data-action="setup">Set the table</button></div>${passControlsHTML()}</section>`;
  if (game.over) {
    const best = Math.max(...game.players.map(p => p.cash));
    const winners = game.players.filter(p => p.cash === best);
    return `<section class="action-panel"><div class="action-eyebrow">The closing bell</div><h3>${winners.length > 1 ? 'A shared victory.' : `${escape(winners[0].name)} ${winners[0].name === 'You' ? 'take' : 'takes'} the table.`}</h3><p class="action-description">${game.turn} moves. All positions settled.<br>${best} coins takes the win.</p><div class="lobby-actions"><button class="button primary" data-action="results">View results</button><button class="button ghost" data-action="setup">New table</button></div>${passControlsHTML()}</section>`;
  }
  if (paused) return `<section class="action-panel"><div class="action-eyebrow">A moment to think</div><h3>The table is paused.</h3><p class="action-description">${escape(currentPlayer(game).name)} ${currentPlayer(game).name === 'You' ? 'play' : 'plays'} next. Take a look around; the cards will wait.</p><div class="lobby-actions"><button class="button primary" data-action="pause">${icon('play')}Resume play</button><button class="button ghost" data-action="rules">How to play</button></div>${tradeControlsHTML()}</section>`;
  const player = currentPlayer(game);
  if (game.pendingShake) return arrangementHTML(player);
  if (player.controller === 'bot') return `<section class="action-panel"><div class="action-eyebrow">${escape(player.name)}’s turn<span class="thinking" aria-hidden="true"><i></i><i></i><i></i></span></div><h3>Reading the market.</h3><p class="action-description">Watch the next prices. A good opening for someone else might become yours.</p><div class="lobby-actions"><button class="button ghost" data-action="pause">${icon('pause')}Pause the table</button></div>${tradeControlsHTML()}</section>`;
  return `<section class="action-panel" aria-label="Trading actions">${tradeControlsHTML()}</section>`;
}

function arrangementHTML(player) {
  const suit = game.pendingShake.suit;
  const pair = game.markets[suit].slice(0, 2);
  const human = player.controller === 'human';
  return `<section class="action-panel arrangement-panel" aria-label="Arrange ${SUITS[suit].name} prices"><div class="action-eyebrow">${SHAKE_COST} coins paid · ${SUITS[suit].name}</div><h3>${human ? 'Choose the new price.' : `${escape(player.name)} is choosing.`}</h3><p class="action-description">${human ? 'Pick the price for Now. The other card becomes Next, then your turn ends.' : 'Both cards are revealed. The bot is considering which price to put first.'}</p><div class="arrange-options">${pair.map((rank, i) => `<button id="arrange-${i}" class="arrange-option" data-action="arrange" data-now="${rank}" ${human ? '' : 'disabled'} aria-label="Set ${SUITS[suit].name} to ${rank} now and ${pair[1 - i]} next">${cardSVG(suit, rank)}<strong>${rank} now</strong><span>${pair[1 - i]} next</span></button>`).join('')}</div><p class="arrange-note">${human ? 'The fee is paid. Choose either order to finish your move.' : 'The fee is paid. No further coins are charged.'}</p></section>`;
}

function passControlsHTML() {
  if (!game || game.over || game.pendingShake) return '';
  const advances = game.passStreak === game.players.length - 1;
  const ends = advances && closedCount(game) + game.markets.filter(m => m.length === 1).length >= 3;
  const explanation = ends ? 'Passing now advances all markets and ends the game.' : advances ? 'The next pass advances every open market.' : 'If everyone passes, all open markets advance.';
  return `<div class="pass-controls"><button id="pass-button" class="button pass-button" data-action="pass" ${isHumanTurn() ? '' : 'disabled'} aria-describedby="pass-info">Pass</button>
    <p id="pass-info" class="pass-explanation"><strong>${game.passStreak} / ${game.players.length} consecutive passes.</strong> ${explanation}</p></div>`;
}

function render() {
  const focusId = root.contains(document.activeElement) ? document.activeElement.id : null;
  const s = state();
  if (selected !== null && !s.markets[selected]?.length) selectMarket(null);
  const active = currentPlayer(s), closed = closedCount(s);
  const log = s.log.slice(-3).reverse();
  root.innerHTML = `<main class="shell">
    <header class="topbar"><div class="brand"><div class="brand-mark" aria-hidden="true">${suitIcon(0, 24)}</div><div><h1>LAST CALL</h1><p>Buy low. Read the table.</p></div></div>
      <nav class="top-actions" aria-label="Game controls">${game && !game.over ? `<button id="pause-button" class="button ghost" data-action="pause" aria-label="${paused ? 'Resume' : 'Pause'} the table">${icon(paused ? 'play' : 'pause')}<span class="pause-text">${paused ? 'Resume' : 'Pause'}</span></button>` : ''}<button class="button ghost" data-action="rules">${icon('help')}<span>How to play</span></button><button class="button" data-action="setup">${icon('settings')}<span>New table</span></button></nav>
    </header>
    <div class="table-heading"><div><div class="eyebrow">${game?.over ? 'The market has closed' : game ? `Move ${s.turn + 1} · ${paused ? 'Paused' : active.name === 'You' ? 'Your turn' : `${escape(active.name)}’s turn`}` : 'A game of good timing'}</div><h2>${game?.over ? 'The last trade is in.' : 'Four markets. Make your move.'}</h2></div><div class="close-progress" title="The game ends immediately when three markets close."><span class="close-pips" aria-hidden="true">${[0, 1, 2].map(i => `<i class="close-pip ${i < closed ? 'filled' : ''}"></i>`).join('')}</span>${closed > 3 ? 'All markets closed' : `${closed} / 3 closed`}</div></div>
    ${resumeNotice ? '<div class="table-message">Welcome back. Your table is just as you left it. <button class="text-button" data-action="dismiss-resume">Dismiss</button></div>' : ''}
    <div class="table-layout"><div class="main-table"><section id="market-grid" class="market-grid" aria-label="Markets">${s.markets.map(marketHTML).join('')}</section><div class="turn-desk">${game ? portfolioHTML() : ''}${actionHTML()}</div></div>
      <aside class="sidebar" aria-label="Players and recent trades"><section><h3 class="sidebar-title">At the table</h3><div class="players">${s.players.map(playerHTML).join('')}</div></section><section class="activity"><div class="activity-heading"><h3 class="sidebar-title">Recent trades</h3><button class="text-button" data-action="history" ${!s.log.length ? 'disabled' : ''}>View all</button></div><div class="activity-items">${log.length ? log.map(e => `<div class="recent-item">${eventHTML(e)}<small>Move ${e.turn}</small></div>`).join('') : '<p class="activity-empty">The table is quiet.<br>The first move is all it takes.</p>'}</div></section></aside>
    </div>
    <footer class="footer"><span>When the third market closes, the game ends.</span><span>${game ? storageOK ? 'Your game saves on this device.' : 'Progress could not be saved in this browser.' : 'One deck. Four choices. Good timing.'}</span></footer>
  </main>`;
  if (focusId) document.getElementById(focusId)?.focus({ preventScroll: true });
  else if (game?.pendingShake && isHumanTurn() && !dialog.open) document.getElementById('arrange-0')?.focus({ preventScroll: true });
}

function clearBot() {
  clearTimeout(botTimer); botTimer = null;
  botWorker?.terminate(); botWorker = null;
}
function scheduleBot() {
  clearBot();
  if (!game || game.over || paused || dialog.open || document.hidden || currentPlayer(game).controller !== 'bot') return;
  const expectedGame = game;
  botTimer = setTimeout(() => {
    const stillCurrent = () => game === expectedGame && !paused && !dialog.open && !document.hidden;
    if (!stillCurrent()) return;
    const player = currentPlayer(game);
    const view = publicView(game);
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    const fallback = () => {
      if (!stillCurrent()) return;
      const choice = chooseBotAction(view, player.difficulty, seededRandom(seed), 6);
      if (choice) perform(choice);
    };
    try {
      const worker = new Worker(new URL('./bot-worker.js', import.meta.url), { type: 'module' });
      botWorker = worker;
      worker.onmessage = ({ data }) => {
        if (botWorker !== worker || !stillCurrent()) return;
        if (data.error) { clearBot(); fallback(); }
        else if (data.action) perform(data.action);
      };
      worker.onerror = event => {
        event.preventDefault();
        if (botWorker !== worker) return;
        clearBot(); fallback();
      };
      worker.postMessage({ view, difficulty: player.difficulty, seed });
    } catch { clearBot(); fallback(); }
  }, config.pace);
}
function perform(action) {
  clearBot();
  try {
    const beforeLength = game.log.length;
    game = applyAction(game, action);
    shakeConfirmSuit = null;
    saleRanks.clear();
    recentSuit = action.kind === 'pass' ? game.log.slice(beforeLength).find(e => e.kind === 'advance')?.moves.map(m => m.suit) ?? null : action.suit;
    resumeNotice = false;
    save(); render();
    const plain = game.log.slice(beforeLength).map(e => eventHTML(e, true).replace(/<[^>]*>/g, '')).join(' ');
    announce(`${plain} ${game.over ? 'Game over.' : game.pendingShake ? `${currentPlayer(game).name}, choose the new price.` : `${currentPlayer(game).name} plays next.`}`);
    if (game.pendingShake && isHumanTurn()) document.getElementById('arrange-0')?.focus({ preventScroll: true });
    recentSuit = null;
    if (game.over) resultTimer = setTimeout(() => openResults(), 650);
    else scheduleBot();
  } catch (error) { announce(error.message); }
}
function startGame() {
  clearBot(); clearTimeout(resultTimer);
  const seed = crypto.getRandomValues(new Uint32Array(1))[0];
  game = createGame(config.seats, seed);
  selectMarket(null); paused = false; resumeNotice = false; recentSuit = null;
  save(); render();
  announce(`A new table is dealt. ${currentPlayer(game).name} goes first.`);
  scheduleBot();
}
function togglePause() {
  if (!game || game.over) return;
  shakeConfirmSuit = null;
  paused = !paused; save(); render(); scheduleBot();
  announce(paused ? 'The table is paused.' : 'Play resumed.');
}

function modal(content, mode) {
  clearBot(); clearTimeout(resultTimer);
  if (shakeConfirmSuit !== null) { shakeConfirmSuit = null; render(); }
  dialogMode = mode;
  dialog.innerHTML = content;
  if (!dialog.open) dialog.showModal();
}
const modalTop = (title, description = '') => `<div class="dialog-top"><div><h2 id="dialog-title">${title}</h2>${description ? `<p>${description}</p>` : ''}</div><button class="icon-button" data-action="close-dialog" aria-label="Close dialog">${icon('close')}</button></div>`;

function openRules() {
  modal(`${modalTop('A game of good timing.', 'Learn the table in a minute.')}<p class="rule-intro">Finish with the most coins.</p>
    <div class="rule-item"><strong>Read the cards</strong><p>Each suit is a market. The large card is its price now; the smaller card is its next price. Aces are 1. Jacks, Queens, and Kings are 11, 12, and 13.</p></div>
    <div class="rule-item"><strong>Take one action</strong><p><b>Buy:</b> pay the current price and keep the card as a share.<br><b>Sell:</b> select one or more cards of one suit in your holdings, then press Sell. Each earns that suit’s current price.<br><b>Shake Up</b> once to review the effect. Press <b>Shake Up?</b> to pay ${SHAKE_COST} coins, discard the current price, and arrange the next two cards.<br><b>Pass:</b> take no trade and keep your cash and shares.</p></div>
    <div class="rule-item"><strong>Trades move the market</strong><p>Buying takes the current-price card. Selling discards it. The next price becomes current. You can hold at most three shares.</p></div>
    <div class="rule-item"><strong>Shake up the forecast</strong><p>Pay ${SHAKE_COST} coins before the new card is revealed. Discard Now, then choose which of the next two cards becomes Now; the other becomes Next. This finishes your turn. You can trade that suit normally on a later turn. With only one card left after the discard, it becomes Now automatically. With none left, the market closes. The fee still applies.</p></div>
    <div class="rule-item"><strong>Wait for your opening</strong><p>Passing ends your turn without changing prices. If everyone passes consecutively, every open market advances once. Buying, selling, or shaking resets the pass count. You can act normally on your next turn.</p></div>
    <div class="rule-item"><strong>Know when to get out</strong><p>When a market runs out of cards, each unsold share pays the last price minus ${CLOSING_FEE} coins, to a minimum of zero. The third closure ends the game. Shares in any market still open pay its full current price. If everyone passed, advance every market and resolve all closures first. Most coins wins. Ties share the win.</p></div>
    <div class="rule-example">If the last Spade is a King and you hold two Spades, sell both for 26 coins. If someone closes Spades first, your two shares pay ${2 * closingPayout(13)} coins.</div>
    <details class="rules-more"><summary>A few table details</summary><p>The starting seat is chosen randomly. In turn order, players begin with 20, 22, 23, 24, and 25 coins to balance the opening advantage.</p><p>Each suit is a shuffled A–K pile, used once. Cards in holdings or discards never return. Shake up rearranges only the two revealed cards; it does not shuffle the pile.</p><p>All holdings and discards are public. Open the trade history to inspect discarded cards. Bots plan through possible replies before their next turn. They can count known cards, but never see the hidden draw order.</p><p>Human players share this device. There are no secret hands, so you can pass it around. Your current game is saved in this browser, including an unfinished Shake up. Once paid, its fee cannot be refunded.</p><p>When selling several shares, the market advances just once. Every share you sell earns the full quote, even on the last card. Buying the last card costs the full quote and immediately pays the reduced closing payout on every share you now hold in that suit, including the one you just bought.</p></details>
    <div class="dialog-bottom"><button class="button primary" data-action="close-dialog">Got it</button></div>`, 'rules');
}

function readDraft() {
  if (!draft || dialogMode !== 'setup') return;
  dialog.querySelectorAll('[data-seat-name]').forEach(input => { draft.seats[Number(input.dataset.seatName)].name = input.value; });
  dialog.querySelectorAll('[data-seat-type]').forEach(input => {
    const seat = draft.seats[Number(input.dataset.seatType)];
    seat.controller = input.value === 'human' ? 'human' : 'bot';
    seat.difficulty = input.value === 'relaxed' ? 'relaxed' : 'tactical';
  });
  const pace = dialog.querySelector('#bot-pace');
  if (pace) draft.pace = Number(pace.value);
}
function openSetup(fresh = true) {
  if (fresh) draft = { count: config.seats.length, pace: config.pace, seats: defaultSeats.map((p, i) => structuredClone(config.seats[i] || p)) };
  modal(`${modalTop('Set the table.', 'Play solo, or share this device with friends.')}<form id="setup-form"><label class="field-label">Players at the table</label><div class="segmented" role="group" aria-label="Number of players">${[2, 3, 4, 5].map(n => `<button type="button" data-count="${n}" class="${draft.count === n ? 'selected' : ''}" aria-pressed="${draft.count === n}">${n} players</button>`).join('')}</div>
    ${draft.seats.slice(0, draft.count).map((p, i) => `<div class="seat-row">${suitIcon(i % 4, 17)}<input type="text" data-seat-name="${i}" aria-label="Name for player ${i + 1}" maxlength="20" value="${escape(p.name)}" required><select data-seat-type="${i}" aria-label="Type for player ${i + 1}"><option value="human" ${p.controller === 'human' ? 'selected' : ''}>Human</option><option value="relaxed" ${p.controller === 'bot' && p.difficulty === 'relaxed' ? 'selected' : ''}>Relaxed bot</option><option value="tactical" ${p.controller === 'bot' && p.difficulty === 'tactical' ? 'selected' : ''}>Tactical bot</option></select></div>`).join('')}
    <p class="setup-note">Both bots look ahead to their next turn. Relaxed bots focus on their own trades; tactical bots explore more outcomes and consider rival positions. All-bot tables are welcome, too.</p>
    <label class="field-label" for="bot-pace">Bot pace</label><select id="bot-pace"><option value="2000" ${draft.pace === 2000 ? 'selected' : ''}>Unhurried</option><option value="1300" ${draft.pace === 1300 ? 'selected' : ''}>Steady</option><option value="600" ${draft.pace === 600 ? 'selected' : ''}>Quick</option></select>
    ${game && !game.over ? '<p class="setup-note">Dealing a new table replaces this game. Cancel to keep playing.</p>' : '<p class="setup-note">A random player goes first. Later seats receive a little extra starting cash.</p>'}
    <div class="setup-footer"><button type="button" class="button ghost" data-action="close-dialog">Cancel</button><button type="submit" class="button primary">Deal the cards</button></div></form>`, 'setup');
}

function openResults() {
  if (!game?.over) return;
  const ranked = [...game.players].sort((a, b) => b.cash - a.cash);
  const tied = ranked.filter(p => p.cash === ranked[0].cash);
  const title = tied.length > 1 ? 'A shared victory.' : ranked[0].name === 'You' ? 'You called it.' : `${escape(ranked[0].name)} takes the table.`;
  modal(`<div style="display:flex;justify-content:flex-end"><button class="icon-button" data-action="close-dialog" aria-label="Close results">${icon('close')}</button></div><div class="results-symbol">${icon('trophy', 40)}</div><div class="result-intro"><h2 id="dialog-title">${title}</h2><p>${game.turn} moves. All shares settled.</p></div>
    ${ranked.map(p => `<div class="result-row ${p.cash === ranked[0].cash ? 'winner' : ''}"><div class="result-name"><span class="avatar">${escape(p.name[0])}</span><span>${escape(p.name)}${p.cash === ranked[0].cash ? ' <span aria-label="winner">♛</span>' : ''}</span></div><div class="result-money"><strong>${p.cash}</strong> coins<small>${p.cash - p.startCash >= 0 ? '+' : ''}${p.cash - p.startCash} from the opening bell</small></div></div>`).join('')}
    <section class="game-recap" aria-label="Game history"></section>
    <div class="dialog-bottom"><button class="button ghost" data-action="close-dialog">Review the table</button><button class="button primary" data-action="again">Play again</button></div>`, 'results');
  mountRecap(dialog.querySelector('.game-recap'), game, event => eventHTML(event, true));
}
function openHistory() {
  const s = state();
  modal(`${modalTop('The trade ledger.', 'Every move, from the opening deal to now.')}<details class="rules-more"><summary>Inspect discarded cards</summary>${SUITS.map((suit, i) => `<div class="discard-row"><span class="discard-label">${suit.name}</span>${s.discarded.filter(c => c.suit === i).sort((a, b) => a.rank - b.rank).map(c => `<span class="share-chip ${suit.color}">${rankName(c.rank)}${suit.symbol}</span>`).join('') || '<span>None yet</span>'}</div>`).join('')}</details><div class="history-list">${[...s.log].reverse().map(e => `<div class="history-item ${['close', 'end', 'advance'].includes(e.kind) ? 'settlement' : ''}"><span class="history-turn">${e.turn}</span><div>${eventHTML(e, true)}</div></div>`).join('') || '<p>No trades yet.</p>'}</div>`, 'history');
}

function openMarketPicker(kind, choices) {
  const buying = kind === 'buy';
  const title = buying ? 'Buy a share' : 'Shake up a market';
  const description = buying ? 'Choose a market to buy one share at the price shown.' : `Choose a market, then confirm the ${SHAKE_COST}-coin fee.`;
  const options = game.markets.map((market, suit) => {
    const available = choices.some(action => action.suit === suit);
    const price = market.length ? coinAmount(market[0]) : 'Closed';
    const lastCard = market.length === 1 ? `<small>Last card · ${coinAmount(closingPayout(market[0]))} per share at close</small>` : '';
    return `<button class="market-choice" data-action="pick-market" data-suit="${suit}" ${available ? '' : 'disabled'}><strong><span class="${SUITS[suit].color}">${suitIcon(suit)}</span>${SUITS[suit].name}</strong><span>${price}</span>${lastCard}</button>`;
  }).join('');
  modal(`${modalTop(title, description)}<div class="market-choices">${options}</div>`, kind + '-market');
}

function confirmShake() {
  shakeConfirmSuit = selected;
  render();
  document.getElementById('shake-button')?.focus({ preventScroll: true });
  announce(`Shake up ${SUITS[selected].name}? ${shakeDescription(game.markets[selected])} Press Shake Up again to confirm.`);
}

function commitMove(action) {
  lockUntil = Date.now() + 300;
  perform(action);
}

function selectMarket(suit) {
  shakeConfirmSuit = null;
  if (selected !== suit) saleRanks.clear();
  selected = suit;
}

function showTradingDesk() {
  const behavior = window.matchMedia('(prefers-reduced-motion:reduce)').matches ? 'instant' : 'smooth';
  document.querySelector('.turn-desk').scrollIntoView({ behavior, block: 'nearest' });
}

document.addEventListener('click', event => {
  const marketButton = event.target.closest('[data-market]');
  if (marketButton && game && !game.over) {
    selectMarket(Number(marketButton.dataset.market));
    recentSuit = null; render();
    if (isHumanTurn()) showTradingDesk();
    return;
  }
  const countButton = event.target.closest('[data-count]');
  if (countButton) { readDraft(); draft.count = Number(countButton.dataset.count); openSetup(false); return; }
  const control = event.target.closest('[data-action]');
  if (!control || control.disabled) return;
  const action = control.dataset.action;
  if (action === 'select-holding') {
    if (!isHumanTurn() || game.pendingShake) return;
    const suit = Number(control.dataset.suit), rank = Number(control.dataset.rank);
    if (!currentPlayer(game).holdings.some(card => card.suit === suit && card.rank === rank)) return;
    selectMarket(suit);
    if (saleRanks.has(rank)) saleRanks.delete(rank);
    else saleRanks.add(rank);
    render();
    showTradingDesk();
    announce(saleRanks.size ? `You receive ${selectedSaleTotal()} if you sell.` : 'Sale selection cleared.');
    return;
  }
  if (action === 'start') startGame();
  if (action === 'setup') openSetup();
  if (action === 'rules') openRules();
  if (action === 'history') openHistory();
  if (action === 'results') openResults();
  if (action === 'pause') togglePause();
  if (action === 'dismiss-resume') { resumeNotice = false; render(); }
  if (action === 'close-dialog') dialog.close();
  if (action === 'again') { dialog.close(); startGame(); }
  if (!isHumanTurn() || Date.now() < lockUntil) return;
  if (game.pendingShake) {
    if (action === 'arrange') commitMove({ kind: 'arrange', suit: game.pendingShake.suit, quantity: 0, now: Number(control.dataset.now) });
    return;
  }
  if (action === 'pass') return commitMove(PASS_ACTION);
  if (action === 'sell' && saleRanks.size) return commitMove({ kind: 'sell', suit: selected, quantity: saleRanks.size, ranks: [...saleRanks] });
  const picking = action === 'pick-market';
  if (picking && dialogMode !== 'buy-market' && dialogMode !== 'shake-market') return;
  const kind = picking ? (dialogMode === 'buy-market' ? 'buy' : 'shake') : action;
  if (kind !== 'buy' && kind !== 'shake') return;
  const choices = legalActions(game).filter(move => move.kind === kind);
  const suit = picking ? Number(control.dataset.suit) : selected;
  if (!choices.length || (suit !== null && !choices.some(move => move.suit === suit))) return announce('That action is not available.');
  if (suit === null) return openMarketPicker(kind, choices);
  if (picking) { dialog.close(); selectMarket(suit); }
  if (kind === 'shake' && shakeConfirmSuit !== suit) return confirmShake();
  commitMove({ kind, suit, quantity: kind === 'buy' ? 1 : 0 });
});

document.addEventListener('keydown', event => {
  if (event.key === 'Enter' && event.repeat && event.target.id === 'shake-button') { event.preventDefault(); return; }
  if (event.key !== 'Escape' || dialog.open) return;
  if (shakeConfirmSuit !== null) {
    shakeConfirmSuit = null;
    render();
    announce('Shake Up canceled.');
  }
  const tip = document.getElementById('shake-tip');
  if (tip) tip.hidden = true;
});
function restoreShakeTip(event) {
  const wrapper = event.target.closest('.shake-control');
  if (wrapper && !wrapper.contains(event.relatedTarget)) wrapper.querySelector('[role="tooltip"]').hidden = false;
}
document.addEventListener('pointerover', restoreShakeTip);
document.addEventListener('focusin', restoreShakeTip);
dialog.addEventListener('submit', event => {
  if (event.target.id !== 'setup-form') return;
  event.preventDefault(); readDraft();
  config = { seats: draft.seats.slice(0, draft.count).map((p, i) => ({ ...p, id: `p${i}`, name: p.name.trim() || `Player ${i + 1}` })), pace: draft.pace };
  dialog.close(); startGame();
});
dialog.addEventListener('close', () => { dialogMode = null; scheduleBot(); });
dialog.addEventListener('click', event => {
  if (event.target !== dialog) return;
  const r = dialog.getBoundingClientRect();
  if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close();
});
document.addEventListener('visibilitychange', () => { if (document.hidden) clearBot(); else scheduleBot(); });
window.addEventListener('pagehide', save);
render(); scheduleBot();
