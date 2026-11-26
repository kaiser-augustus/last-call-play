import { SUITS } from './engine.js';

const playerColors = ['#efcc85', '#79c7de', '#ed978c', '#b7a4f0', '#98ce90'];
const priceColor = '#c2d9bd';
const trade = event => event.kind === 'buy' || event.kind === 'sell';

// The ledger records execution prices, fees and settlement amounts. Rewind it
// from the final table so older saves work without reproducing their shuffles.
export function gameTimeline(game) {
  const prices = game.markets.map(market => market[0] ?? null);
  const accounts = new Map(game.players.map(player => [player.id, {
    cash: player.cash,
    shares: SUITS.map((_, suit) => player.holdings.filter(card => card.suit === suit).length),
  }]));

  function snapshot(turn, events) {
    return {
      turn, events, prices: [...prices],
      players: [...accounts.values()].map(({ cash, shares }) => ({
        cash, shares: [...shares],
        wealth: shares.reduce((total, count, suit) => total + count * (prices[suit] ?? 0), cash),
      })),
    };
  }

  function rewind(event) {
    if (trade(event)) {
      const account = accounts.get(event.playerId);
      const bought = event.kind === 'buy' ? 1 : -event.quantity;
      account.shares[event.suit] -= bought;
      account.cash += bought * event.price;
      prices[event.suit] = event.price;
    } else if (event.kind === 'shake') {
      accounts.get(event.playerId).cash += event.fee ?? 0;
      prices[event.suit] = event.price;
    } else if (event.kind === 'advance') {
      for (const move of event.moves) prices[move.suit] = move.from;
    } else if (event.kind === 'close' || event.kind === 'end') {
      for (const payout of event.payouts) {
        const account = accounts.get(payout.playerId);
        account.cash -= payout.amount;
        account.shares[payout.suit] += payout.quantity;
      }
    }
    // A pass alone changes no quote. An arrangement belongs to the same
    // move as its Shake, whose execution price restores the previous quote.
  }

  const frames = [];
  let end = game.log.length;
  while (end > 0) {
    let start = end - 1;
    const turn = game.log[start].turn;
    while (start > 0 && game.log[start - 1].turn === turn) start--;
    const events = game.log.slice(start, end);
    frames.push(snapshot(turn, events));
    for (let index = end - 1; index >= start; index--) rewind(game.log[index]);
    end = start;
  }
  const firstTurn = frames.length ? frames.at(-1).turn - 1 : game.turn;
  frames.push(snapshot(firstTurn, []));
  return frames.reverse();
}

const xPercent = (index, last) => last ? 100 * index / last : 0;
const yPercent = (value, low, high) => 100 * (high - value) / (high - low);

function seriesPath(values, low, high, steps) {
  let path = '';
  values.forEach((value, index) => {
    const x = (10 * xPercent(index, values.length - 1)).toFixed(2);
    const prior = index > 0 && values[index - 1] != null;
    if (steps && prior) path += `H${x}`;
    if (value == null) return;
    const y = yPercent(value, low, high).toFixed(2);
    if (steps && prior) path += `V${y}`;
    else path += `${prior ? 'L' : 'M'}${x},${y}`;
  });
  return path;
}

function chartHTML(frames, series, low, high, steps, label) {
  const ticks = [high, (high + low) / 2, low];
  const paths = series.map(({ values, color }) =>
    `<path d="${seriesPath(values, low, high, steps)}" stroke="${color}" fill="none" stroke-width="2" vector-effect="non-scaling-stroke"/>`
  ).join('');
  return `<div class="recap-chart">
    <div class="chart-y" aria-hidden="true">${ticks.map(tick => `<span>${tick}</span>`).join('')}</div>
    <div class="chart-field" data-plot>
      <svg viewBox="0 0 1000 100" preserveAspectRatio="none" role="img" aria-label="${label}">${paths}</svg>
      <span class="chart-cursor" aria-hidden="true"></span>
    </div>
    <div class="chart-x" aria-hidden="true"><span>Move ${frames[0].turn}</span><span>${frames.at(-1).turn}</span></div>
  </div>`;
}

export function mountRecap(container, game, describeEvent) {
  const frames = gameTimeline(game);
  const last = frames.length - 1;
  const wealthSeries = game.players.map((_, player) => ({
    color: playerColors[player], values: frames.map(frame => frame.players[player].wealth),
  }));
  const maxWealth = Math.max(10, ...wealthSeries.map(series => Math.max(...series.values)));
  const ceiling = Math.ceil(maxWealth / 10) * 10;
  let index = last;
  let suit = game.log.findLast(trade)?.suit ?? 0;
  container.innerHTML = `<div class="recap-heading"><h3>Game history</h3><output for="recap-turn" class="recap-turn"></output></div>
    <div class="recap-navigation"><button type="button" data-step="-1" aria-label="Previous move">‹</button><input type="range" id="recap-turn" aria-label="Inspect move" min="0" max="${last}" value="${last}"><button type="button" data-step="1" aria-label="Next move">›</button></div>
    <div class="recap-event" aria-live="polite"></div>
    <section class="recap-section"><h4>Player wealth</h4><p class="recap-help">Cash plus the value of shares after each move, in coins.</p>
      ${chartHTML(frames, wealthSeries, 0, ceiling, false, 'Each player’s wealth over the game')}
      <ul class="wealth-key">${game.players.map((_, i) => `<li style="--series:${playerColors[i]}"><span class="wealth-name"></span><strong></strong><small></small></li>`).join('')}</ul>
    </section>
    <section class="recap-section"><div class="recap-heading"><h4>Market prices</h4><span class="recap-quote"></span></div>
      <div class="recap-suits" role="group" aria-label="Market to inspect">${SUITS.map((market, i) =>
        `<button type="button" data-recap-suit="${i}"><span class="${market.color}" aria-hidden="true">${market.symbol}</span> ${market.name}</button>`
      ).join('')}</div>
      <div class="market-chart"></div><div class="trade-key"><span>▲ Buy</span><span>▼ Sell</span><small></small></div>
    </section>`;

  const slider = container.querySelector('#recap-turn');
  const keyRows = [...container.querySelectorAll('.wealth-key li')];
  keyRows.forEach((row, i) => { row.querySelector('.wealth-name').textContent = game.players[i].name; });

  function showMove(nextIndex) {
    index = Math.max(0, Math.min(last, nextIndex));
    const frame = frames[index];
    const moveLabel = `Move ${frame.turn} of ${frames[last].turn}`;
    container.querySelector('.recap-turn').textContent = moveLabel;
    slider.value = index;
    slider.setAttribute('aria-valuetext', moveLabel);
    container.querySelector('[data-step="-1"]').disabled = index === 0;
    container.querySelector('[data-step="1"]').disabled = index === last;
    for (const cursor of container.querySelectorAll('.chart-cursor')) cursor.style.left = xPercent(index, last) + '%';
    container.querySelector('.recap-event').innerHTML = frame.events.length
      ? frame.events.map(describeEvent).join(' ') : frame.turn === 0 ? 'Opening deal.' : 'Start of the recorded moves.';
    const quote = frame.prices[suit];
    container.querySelector('.recap-quote').textContent = quote === null ? 'Market closed' : `Quote: ${quote} ${quote === 1 ? 'coin' : 'coins'}`;
    frame.players.forEach((player, i) => {
      keyRows[i].querySelector('strong').textContent = player.wealth;
      const holdings = player.shares.flatMap((count, s) => count ? [`${count}${SUITS[s].symbol}`] : []);
      keyRows[i].querySelector('small').textContent = `${player.cash} cash · ${holdings.join(' ') || '0 shares'}`;
    });
  }

  function showMarket(nextSuit) {
    suit = nextSuit;
    for (const button of container.querySelectorAll('[data-recap-suit]')) {
      button.setAttribute('aria-pressed', Number(button.dataset.recapSuit) === suit);
    }
    const chart = container.querySelector('.market-chart');
    const series = [{ color: priceColor, values: frames.map(frame => frame.prices[suit]) }];
    chart.innerHTML = chartHTML(frames, series, 1, 13, true, SUITS[suit].name + ' prices and trades');
    const plot = chart.querySelector('[data-plot]');
    frames.forEach((frame, i) => {
      const event = frame.events.find(event => trade(event) && event.suit === suit);
      if (!event) return;
      const seat = game.players.findIndex(player => player.id === event.playerId);
      const marker = document.createElement('button');
      marker.type = 'button';
      marker.className = 'trade-marker';
      marker.dataset.tradeIndex = i;
      marker.textContent = event.kind === 'buy' ? '▲' : '▼';
      const verb = event.kind === 'buy' ? 'bought' : 'sold';
      marker.title = `Move ${frame.turn}. ${game.players[seat].name} ${verb} ${event.quantity} ${event.quantity === 1 ? 'share' : 'shares'} in ${SUITS[suit].name} at ${event.price}.`;
      marker.setAttribute('aria-label', marker.title);
      marker.style.color = playerColors[seat];
      marker.style.left = xPercent(i, last) + '%';
      marker.style.top = yPercent(event.price, 1, 13) + '%';
      plot.append(marker);
    });
    container.querySelector('.trade-key small').textContent = plot.querySelector('.trade-marker')
      ? 'Choose a trade to see who made it.' : 'No trades in this suit.';
    showMove(index);
  }

  slider.addEventListener('input', () => showMove(Number(slider.value)));
  container.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (button?.dataset.step !== undefined) return showMove(index + Number(button.dataset.step));
    if (button?.dataset.recapSuit !== undefined) return showMarket(Number(button.dataset.recapSuit));
    if (button?.dataset.tradeIndex !== undefined) return showMove(Number(button.dataset.tradeIndex));
    const field = event.target.closest('[data-plot]');
    if (field) {
      const bounds = field.getBoundingClientRect();
      showMove(Math.round((event.clientX - bounds.left) * last / bounds.width));
    }
  });
  showMarket(suit);
}
