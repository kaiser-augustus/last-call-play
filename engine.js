// Last Call rules. Bots receive publicView only.
export const SUITS = [
  { name: 'Spades', symbol: '♠', color: 'black' },
  { name: 'Hearts', symbol: '♥', color: 'red' },
  { name: 'Diamonds', symbol: '♦', color: 'red' },
  { name: 'Clubs', symbol: '♣', color: 'black' },
];
export const STARTING_CASH = [20, 22, 23, 24, 25];
export const SHAKE_COST = 5;
export const CLOSING_FEE = 3;
export const closingPayout = quote => Math.max(0, quote - CLOSING_FEE);
export const PASS_ACTION = Object.freeze({ kind: 'pass', suit: -1, quantity: 0 });
export const rankName = rank => ({ 1: 'A', 11: 'J', 12: 'Q', 13: 'K' }[rank] || String(rank));
export const currentPlayer = state => state.players[state.turn % state.players.length];
export const closedCount = state => state.markets.filter(m => m.length === 0).length;

export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a += 0x6D2B79F5;
    let t = a;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

function shuffle(items, random) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function createGame(seats, seed, randomizeSeats = true) {
  if (!Array.isArray(seats) || seats.length < 2 || seats.length > 5) throw Error('Choose 2–5 players.');
  const random = seededRandom(seed);
  const order = randomizeSeats ? shuffle(seats, random) : seats;
  const players = order.map((p, i) => ({
    id: p.id || `p${i}`, name: String(p.name || `Player ${i + 1}`).trim().slice(0, 20),
    controller: p.controller === 'bot' ? 'bot' : 'human',
    difficulty: p.difficulty === 'relaxed' ? 'relaxed' : 'tactical',
    cash: STARTING_CASH[i], startCash: STARTING_CASH[i], holdings: [],
  }));
  if (new Set(players.map(p => p.id)).size !== players.length) throw Error('Player IDs must be unique.');
  return {
    version: 4, seed: seed >>> 0, turn: 0, over: false, players, pendingShake: null,
    passStreak: 0, passCount: 0, autoAdvancedCards: 0,
    markets: Array.from({ length: 4 }, () => shuffle(Array.from({ length: 13 }, (_, i) => i + 1), random)),
    discarded: [], closingPrices: [null, null, null, null], log: [],
  };
}

export function legalActions(state) {
  if (state.over) return [];
  if (state.pendingShake) {
    const suit = state.pendingShake.suit;
    const market = state.markets[suit];
    const prices = Array.isArray(market) ? market.slice(0, 2) : [market.current, market.next];
    return prices.map(now => ({ kind: 'arrange', suit, quantity: 0, now }));
  }
  const player = currentPlayer(state);
  const actions = [];
  state.markets.forEach((market, suit) => {
    // Accept both a complete state and a public observation.
    const price = Array.isArray(market) ? market[0] : market.current;
    const count = Array.isArray(market) ? market.length : market.count;
    if (!count) return;
    if (player.cash >= price && player.holdings.length < 3) actions.push({ kind: 'buy', suit, quantity: 1 });
    const owned = player.holdings.filter(c => c.suit === suit).length;
    for (let quantity = 1; quantity <= owned; quantity++) actions.push({ kind: 'sell', suit, quantity });
    if (player.cash >= SHAKE_COST) actions.push({ kind: 'shake', suit, quantity: 0 });
  });
  actions.push({ ...PASS_ACTION });
  return actions;
}

function settle(state, suit, settlementPrice) {
  const payouts = [];
  for (const player of state.players) {
    const shares = player.holdings.filter(c => c.suit === suit);
    if (!shares.length) continue;
    const amount = shares.length * settlementPrice;
    player.cash += amount;
    player.holdings = player.holdings.filter(c => c.suit !== suit);
    state.discarded.push(...shares);
    payouts.push({ playerId: player.id, quantity: shares.length, price: settlementPrice, amount, suit });
  }
  return payouts;
}

function closeMarket(state, suit, price) {
  const payoutPrice = closingPayout(price);
  state.closingPrices[suit] = price;
  state.log.push({ kind: 'close', turn: state.turn + 1, suit, price, payoutPrice, payouts: settle(state, suit, payoutPrice) });
}

function finishTurn(state) {
  state.turn++;
  if (closedCount(state) >= 3) {
    state.over = true;
    const payouts = state.markets.flatMap((m, suit) => m.length ? settle(state, suit, m[0]) : []);
    state.log.push({ kind: 'end', turn: state.turn, payouts });
  }
  return state;
}

function sharesToSell(holdings, { suit, quantity, ranks }) {
  const owned = holdings.filter(card => card.suit === suit);
  // Bots and older quantity-only actions sell in acquisition order.
  if (ranks === undefined) return owned.slice(0, quantity);
  if (!Array.isArray(ranks) || ranks.length !== quantity) throw Error('Select the cards to sell.');
  const sold = owned.filter(card => ranks.includes(card.rank));
  if (sold.length !== quantity) throw Error('Choose different cards you hold in that suit.');
  return sold;
}

export function applyAction(state, action) {
  if (!action || !legalActions(state).some(a => a.kind === action.kind && a.suit === action.suit && a.quantity === action.quantity && a.now === action.now)) {
    throw Error('That action is not available.');
  }
  const next = structuredClone(state);
  const player = currentPlayer(next);
  if (action.kind === 'arrange') {
    const market = next.markets[action.suit];
    if (market[0] !== action.now) [market[0], market[1]] = [market[1], market[0]];
    next.pendingShake = null;
    next.log.push({ kind: 'arrange', turn: next.turn + 1, playerId: player.id, suit: action.suit, now: market[0], next: market[1] });
    return finishTurn(next);
  }
  if (action.kind === 'pass') {
    next.passStreak++;
    next.passCount++;
    next.log.push({ kind: 'pass', turn: next.turn + 1, playerId: player.id, streak: next.passStreak });
    if (next.passStreak === next.players.length) {
      const moves = [];
      // Complete the entire simultaneous advance before any end-game settlement.
      next.markets.forEach((market, suit) => {
        if (!market.length) return;
        const price = market.shift();
        next.discarded.push({ suit, rank: price });
        next.autoAdvancedCards++;
        moves.push({ suit, from: price, to: market[0] ?? null });
      });
      next.log.push({ kind: 'advance', turn: next.turn + 1, moves });
      for (const move of moves) {
        if (move.to === null) closeMarket(next, move.suit, move.from);
      }
      next.passStreak = 0;
    }
    return finishTurn(next);
  }
  next.passStreak = 0;
  const market = next.markets[action.suit];
  const price = market.shift();
  const event = { turn: next.turn + 1, kind: action.kind, playerId: player.id, suit: action.suit, quantity: action.quantity, price, nextPrice: market[0] ?? null };
  if (action.kind === 'shake') {
    player.cash -= SHAKE_COST;
    event.fee = SHAKE_COST;
    if (market.length >= 2) {
      next.pendingShake = { suit: action.suit, playerId: player.id };
      event.choosing = true;
    }
  }
  if (action.kind === 'buy') {
    player.cash -= price;
    player.holdings.push({ suit: action.suit, rank: price });
  } else {
    next.discarded.push({ suit: action.suit, rank: price });
    if (action.kind === 'sell') {
      const sold = sharesToSell(player.holdings, action);
      player.holdings = player.holdings.filter(card => !sold.includes(card));
      next.discarded.push(...sold);
      player.cash += price * sold.length;
      if (action.ranks !== undefined) event.ranks = sold.map(card => card.rank);
    }
  }
  next.log.push(event);
  if (next.pendingShake) return next;
  if (!market.length) closeMarket(next, action.suit, price);
  return finishTurn(next);
}

export function publicView(state) {
  const exposed = [...state.discarded, ...state.players.flatMap(p => p.holdings)];
  state.markets.forEach((m, suit) => m.slice(0, 2).forEach(rank => exposed.push({ suit, rank })));
  return {
    turn: state.turn, over: state.over, passStreak: state.passStreak,
    passCount: state.passCount, autoAdvancedCards: state.autoAdvancedCards,
    pendingShake: state.pendingShake ? { ...state.pendingShake } : null,
    closingPrices: [...state.closingPrices],
    players: structuredClone(state.players),
    markets: state.markets.map((m, suit) => ({
      current: m[0] ?? null, next: m[1] ?? null, count: m.length,
      unseenRanks: Array.from({ length: 13 }, (_, i) => i + 1).filter(rank => !exposed.some(c => c.suit === suit && c.rank === rank)),
    })),
  };
}

export function botScores(view, difficulty = 'tactical') {
  const index = view.turn % view.players.length;
  const counts = view.players.map(p => SUITS.map((_, s) => p.holdings.filter(c => c.suit === s).length));
  const old = [], advanced = [];
  for (const m of view.markets) {
    if (m.count === 0) { old.push(0); advanced.push(0); continue; }
    // An unsold share on the last card is exposed to the closing fee.
    if (m.count === 1) { old.push(closingPayout(m.current)); advanced.push(0); continue; }
    const mean = m.unseenRanks.length ? m.unseenRanks.reduce((a, b) => a + b, 0) / m.unseenRanks.length : m.next;
    old.push(.25 * m.current + .25 * m.next + .5 * mean);
    advanced.push(m.count === 2 ? closingPayout(m.next) : .25 * m.next + .75 * mean);
  }
  const valueAt = values => view.players.map((player, p) => player.cash + counts[p].reduce((sum, count, s) => sum + count * values[s], 0));
  const utility = wealth => wealth[index] - (difficulty === 'relaxed' ? 0 : .5 * Math.max(...wealth.filter((_, p) => p !== index)));
  const closed = view.markets.filter(m => !m.count).length;
  return legalActions(view).map(action => {
    const { suit, quantity, kind } = action;
    if (kind === 'arrange') {
      const m = view.markets[suit];
      const other = action.now === m.current ? m.next : m.current;
      const mean = m.unseenRanks.length ? m.unseenRanks.reduce((a, b) => a + b, 0) / m.unseenRanks.length : other;
      const values = [...old];
      values[suit] = .25 * action.now + .25 * other + .5 * mean;
      return { action, score: utility(valueAt(values)) };
    }
    if (kind === 'pass') {
      const advances = view.passStreak === view.players.length - 1;
      const closing = view.markets.map(m => advances && m.count === 1);
      const terminal = closed + closing.filter(Boolean).length >= 3;
      const values = !advances ? old : terminal ? view.markets.map(m => m.next || 0) : advanced;
      const wealth = view.players.map((player, p) => player.cash + counts[p].reduce((sum, count, s) =>
        sum + count * (closing[s] ? closingPayout(view.markets[s].current) : values[s]), 0));
      return { action, score: utility(wealth) };
    }
    const price = view.markets[suit].current;
    const closes = view.markets[suit].count === 1;
    const terminal = closes && closed === 2;
    if (kind === 'shake' && view.markets[suit].count >= 3) {
      const m = view.markets[suit];
      const total = m.unseenRanks.reduce((a, b) => a + b, 0);
      // Pay before the reveal: average over every possible newly exposed card.
      // Choosing its order is allowed only after that card becomes public.
      const outcomes = m.unseenRanks.map(revealed => Math.max(...[m.next, revealed].map(now => {
        const other = now === m.next ? revealed : m.next;
        const tailMean = m.unseenRanks.length > 1 ? (total - revealed) / (m.unseenRanks.length - 1) : other;
        const values = [...old];
        values[suit] = .25 * now + .25 * other + .5 * tailMean;
        const wealth = valueAt(values);
        wealth[index] -= SHAKE_COST;
        return utility(wealth);
      })));
      return { action, score: outcomes.reduce((a, b) => a + b, 0) / outcomes.length };
    }
    const values = terminal ? view.markets.map(m => m.current || 0) : [...old];
    values[suit] = terminal ? 0 : advanced[suit];
    const wealth = view.players.map((p, i) => {
      const shares = [...counts[i]];
      let cash = p.cash;
      if (i === index) {
        if (kind === 'shake') cash -= SHAKE_COST;
        if (kind === 'buy') { cash -= price; shares[suit]++; }
        if (kind === 'sell') { cash += price * quantity; shares[suit] -= quantity; }
      }
      if (closes) { cash += shares[suit] * closingPayout(price); shares[suit] = 0; }
      return cash + shares.reduce((sum, count, s) => sum + count * values[s], 0);
    });
    return { action, score: utility(wealth) };
  });
}

export function chooseBotAction(view, difficulty = 'tactical', random = Math.random, sampleCount) {
  return bestAction(lookaheadScores(view, difficulty, random, sampleCount), random);
}

function bestAction(options, random) {
  if (!options.length) return null;
  const best = Math.max(...options.map(o => o.score));
  const finalists = options.filter(o => Math.abs(o.score - best) < 1e-8);
  // Don't spend cash or disturb the table when waiting is equally good.
  return finalists.find(o => o.action.kind === 'pass')?.action || finalists[Math.floor(random() * finalists.length)].action;
}

export function chooseQuickAction(view, difficulty = 'tactical', random = Math.random) {
  return bestAction(botScores(view, difficulty), random);
}

export function samplePublicState(view, random) {
  // Reconstruct possible worlds from public cards, never the real shuffle seed
  // or hidden order. Sorting makes identical observations sample identically.
  const markets = view.markets.map(m => m.count ? [m.current, ...(m.count > 1 ? [m.next] : []), ...shuffle([...m.unseenRanks].sort((a, b) => a - b), random)] : []);
  const players = structuredClone(view.players);
  const occupied = new Set([...markets.flatMap((m, suit) => m.map(rank => `${suit}:${rank}`)), ...players.flatMap(p => p.holdings.map(c => `${c.suit}:${c.rank}`))]);
  return {
    version: 4, seed: 0, turn: view.turn, over: view.over, players, markets,
    passStreak: view.passStreak, passCount: view.passCount, autoAdvancedCards: view.autoAdvancedCards,
    pendingShake: view.pendingShake ? { ...view.pendingShake } : null,
    closingPrices: [...view.closingPrices],
    log: view.pendingShake ? [{ kind: 'shake', ...view.pendingShake, fee: SHAKE_COST, turn: view.turn + 1 }] : [],
    discarded: Array.from({ length: 52 }, (_, i) => ({ suit: Math.floor(i / 13), rank: i % 13 + 1 })).filter(c => !occupied.has(`${c.suit}:${c.rank}`)),
  };
}

function simulateTurn(state, action, difficulty, random) {
  let next = applyAction(state, action);
  if (next.pendingShake) next = applyAction(next, chooseQuickAction(publicView(next), difficulty, random));
  return next;
}

export function lookaheadScores(view, difficulty = 'tactical', random = Math.random, sampleCount) {
  const actions = legalActions(view);
  if (!actions.length) return [];
  const count = sampleCount ?? (difficulty === 'relaxed' ? 6 : view.players.length >= 4 ? 28 : 16);
  const player = view.turn % view.players.length;
  const seeds = Array.from({ length: count }, () => Math.floor(random() * 4294967296));
  const worlds = seeds.map(seed => samplePublicState(view, seededRandom(seed)));
  return actions.map(action => {
    let sum = 0;
    for (let sample = 0; sample < count; sample++) {
      const rng = seededRandom(seeds[sample] ^ 0x51A7B07);
      let next = simulateTurn(worlds[sample], action, difficulty, rng);
      for (let reply = 0; reply < view.players.length - 1 && !next.over; reply++) {
        const opponent = currentPlayer(next);
        // Include profit-focused replies as well as relative-score replies;
        // human opponents need not behave exactly like the tactical bot.
        const mode = opponent.difficulty === 'relaxed' || sample % 4 === 3 ? 'relaxed' : 'tactical';
        next = simulateTurn(next, chooseQuickAction(publicView(next), mode, rng), mode, rng);
      }
      if (next.over) {
        const rivals = next.players.filter((_, p) => p !== player).map(p => p.cash);
        sum += next.players[player].cash - (difficulty === 'relaxed' ? 0 : .5 * Math.max(...rivals));
      } else {
        // Value the best move when our turn actually returns, including selling
        // at an available quote or passing. A forecast consumed by a rival is gone.
        sum += Math.max(...botScores(publicView(next), difficulty).map(o => o.score));
      }
    }
    return { action, score: sum / count };
  });
}

export function assertValidState(state) {
  if (state?.version !== 4 || !Array.isArray(state.players) || state.players.length < 2 || state.players.length > 5 || !Number.isInteger(state.turn) || state.turn < 0 || state.turn > 52 * state.players.length) throw Error('Invalid saved game.');
  if (!Number.isInteger(state.passStreak) || state.passStreak < 0 || state.passStreak >= state.players.length || !Number.isInteger(state.passCount) || state.passCount < state.passStreak || state.passCount > state.turn || !Number.isInteger(state.autoAdvancedCards) || state.autoAdvancedCards < 0 || state.autoAdvancedCards > 52) throw Error('Invalid pass accounting.');
  if (state.markets?.length !== 4 || state.closingPrices?.length !== 4 || !Array.isArray(state.log)) throw Error('Invalid markets.');
  const cards = [...state.discarded, ...state.players.flatMap(p => p.holdings), ...state.markets.flatMap((m, suit) => m.map(rank => ({ suit, rank })))];
  const keys = cards.map(c => `${c.suit}:${c.rank}`);
  if (cards.length !== 52 || new Set(keys).size !== 52 || cards.some(c => !Number.isInteger(c.rank) || c.rank < 1 || c.rank > 13 || !Number.isInteger(c.suit) || c.suit < 0 || c.suit > 3)) throw Error('Invalid card accounting.');
  if (state.players.some(p => !Number.isInteger(p.cash) || p.cash < 0 || p.holdings.length > 3 || !['bot', 'human'].includes(p.controller) || typeof p.name !== 'string')) throw Error('Invalid player.');
  if (state.over !== (closedCount(state) >= 3) || (state.over && state.players.some(p => p.holdings.length))) throw Error('Invalid settlement.');
  if (state.pendingShake !== null) {
    const pending = state.pendingShake;
    const event = state.log.at(-1);
    if (!pending || !Number.isInteger(pending.suit) || pending.suit < 0 || pending.suit > 3 || state.markets[pending.suit].length < 2 || pending.playerId !== currentPlayer(state).id || state.over || state.passStreak !== 0 || event?.kind !== 'shake' || event.suit !== pending.suit || event.playerId !== pending.playerId || event.fee !== SHAKE_COST || event.turn !== state.turn + 1) throw Error('Invalid pending shake.');
  }
  if (52 - state.markets.reduce((sum, m) => sum + m.length, 0) !== state.turn - state.passCount + state.autoAdvancedCards + (state.pendingShake ? 1 : 0)) throw Error('Invalid turn count.');
  return true;
}

export function restoreGame(saved) {
  const state = structuredClone(saved);
  if (state?.version === 2) {
    state.version = 3;
    state.passStreak = 0;
    state.passCount = 0;
    state.autoAdvancedCards = 0;
  }
  if (state?.version === 3) {
    state.version = 4;
    state.pendingShake = null;
  }
  assertValidState(state);
  return state;
}
