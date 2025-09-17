// Farkle Revamp with contrast, dice pips, fixed flow, "on board" rule, and steal option
// Scoring variant: straight=1500, three pairs=1500, two triplets=2500,
// 3-kind face*100 (1s=1000), 4-kind=2x, 5-kind=3x, 6-kind=4x, singles 1=100, 5=50

const state = {
  players: [{ name: 'Player 1', score: 0, started: false }, { name: 'Player 2', score: 0, started: false }],
  current: 0,
  turnPoints: 0,
  dice: [], // current dice objects {value, selected}
  hasRolled: false,
  scoredThisRoll: false,
  target: 10000,
  // steal info about previous player's last bank
  steal: { available: false, amount: 0, diceCount: 6, from: null },
};

const els = {
  names: [document.querySelector('#p0 .name'), document.querySelector('#p1 .name')],
  scores: [document.getElementById('score0'), document.getElementById('score1')],
  turnName: document.getElementById('turnName'),
  turnPoints: document.getElementById('turnPoints'),
  msg: document.getElementById('msg'),
  diceGrid: document.getElementById('diceGrid'),
  rollBtn: document.getElementById('rollBtn'),
  scoreBtn: document.getElementById('scoreBtn'),
  bankBtn: document.getElementById('bankBtn'),
  stealBtn: document.getElementById('stealBtn'),
  passBtn: document.getElementById('passBtn'),
  resetBtn: document.getElementById('resetBtn'),
  targetInput: document.getElementById('targetInput'),
  winDialog: document.getElementById('winDialog'),
  winnerTitle: document.getElementById('winnerTitle'),
  targetDisplay: document.getElementById('targetDisplay'),
  newGameBtn: document.getElementById('newGameBtn'),
  installBtn: document.getElementById('installBtn'),
};

function init() {
  const saved = localStorage.getItem('farkle-state-v2');
  if (saved) {
    try {
      const s = JSON.parse(saved);
      Object.assign(state, s);
    } catch {}
  }
  hookUI();
  render();
  registerSW();
}
function save() {
  localStorage.setItem('farkle-state-v2', JSON.stringify(state));
}

function hookUI() {
  els.names.forEach((el, idx) => {
    el.addEventListener('input', () => {
      state.players[idx].name = el.textContent.trim() || `Player ${idx+1}`;
      render();
      save();
    });
  });
  els.rollBtn.addEventListener('click', roll);
  els.scoreBtn.addEventListener('click', setAsideSelected);
  els.bankBtn.addEventListener('click', bank);
  els.stealBtn.addEventListener('click', attemptSteal);
  els.passBtn.addEventListener('click', () => endTurn(false, true));
  els.resetBtn.addEventListener('click', resetGame);
  els.targetInput.addEventListener('change', () => {
    state.target = Math.max(1000, parseInt(els.targetInput.value || '10000', 10));
    els.targetDisplay.textContent = state.target;
    save();
  });
  els.newGameBtn.addEventListener('click', () => {
    resetGame();
    els.winDialog.close();
  });

  // Install prompt handling
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    window.deferredPrompt = e;
    els.installBtn.hidden = false;
  });
  els.installBtn.addEventListener('click', async () => {
    const p = window.deferredPrompt;
    if (!p) return;
    p.prompt();
    const { outcome } = await p.userChoice;
    if (outcome) els.installBtn.hidden = true;
    window.deferredPrompt = null;
  });
}

function render() {
  els.names[0].textContent = state.players[0].name;
  els.names[1].textContent = state.players[1].name;
  els.scores[0].textContent = state.players[0].score;
  els.scores[1].textContent = state.players[1].score;
  els.turnName.textContent = state.players[state.current].name;
  els.turnPoints.textContent = state.turnPoints;
  els.targetInput.value = state.target;
  els.targetDisplay.textContent = state.target;

  // Dice
  const g = els.diceGrid;
  g.innerHTML = '';
  if (!state.hasRolled && state.dice.length === 0) {
    const help = document.createElement('div');
    help.className = 'msg';
    help.textContent = 'Tap Roll to start';
    g.appendChild(help);
  } else {
    state.dice.forEach((d, idx) => {
      const b = document.createElement('button');
      b.className = 'die' + (d.selected ? ' selected' : '');
      b.innerHTML = dieSVG(d.value, d.selected);
      b.addEventListener('click', () => {
        if (!state.hasRolled) return;
        d.selected = !d.selected;
        render();
      });
      g.appendChild(b);
    });
  }

  // Buttons enable/disable
  els.scoreBtn.disabled = !state.hasRolled;
  els.bankBtn.disabled = state.turnPoints === 0;
  // Roll rule: must score at least once after a roll before rolling again, unless hot dice
  const canRollHotDice = state.dice.length === 0 && state.hasRolled;
  const canRollAfterScore = state.scoredThisRoll && state.dice.length > 0;
  const atStart = !state.hasRolled;
  els.rollBtn.disabled = !(atStart || canRollAfterScore || canRollHotDice);

  // Steal available only at the start of a turn (before the first roll)
  els.stealBtn.disabled = !(state.steal.available && !state.hasRolled && state.steal.from !== state.current);

  els.passBtn.disabled = !state.hasRolled && state.turnPoints === 0;
}

function resetTurn() {
  state.turnPoints = 0;
  state.dice = [];
  state.hasRolled = false;
  state.scoredThisRoll = false;
  els.msg.textContent = '';
}

function resetGame() {
  state.players = state.players.map((p, i) => ({ name: `Player ${i+1}`, score: 0, started: false }));
  state.current = 0;
  state.steal = { available: false, amount: 0, diceCount: 6, from: null };
  resetTurn();
  save();
  render();
}

function roll() {
  const count = state.dice.length === 0 ? 6 : state.dice.length;
  // If a steal attempt hasn't been taken yet and is available, disable it after first standard roll
  if (!state.hasRolled) {
    // starting a normal turn cancels steal if not used
    // (player can still choose to press "Steal" before this first roll)
    // no state change needed here
  }
  state.dice = Array.from({ length: count }, () => ({ value: Math.floor(Math.random() * 6) + 1, selected: false }));
  state.hasRolled = true;
  state.scoredThisRoll = false;
  els.msg.textContent = '';
  if (!hasAnyScore(state.dice.map(d => d.value))) {
    els.msg.textContent = 'Farkle! No scoring dice — turn over.';
    endTurn(true, false);
    return;
  }
  render();
}

function setAsideSelected() {
  const selected = state.dice.filter(d => d.selected).map(d => d.value).sort();
  if (selected.length === 0) return;
  const points = scoreFor(selected);
  if (points > 0) {
    state.turnPoints += points;
    // remove selected dice
    state.dice = state.dice.filter(d => !d.selected);
    state.scoredThisRoll = true;
    els.msg.textContent = `Set aside +${points}.`;
  } else {
    els.msg.textContent = "Selected dice don’t make a valid score.";
  }
  render();
  save();
}

function bank() {
  if (state.turnPoints <= 0) return;
  const cur = state.players[state.current];
  // On-board rule: first bank must be >= 500
  if (!cur.started && state.turnPoints < 500) {
    els.msg.textContent = 'Need at least 500 points in a single turn to get on the board.';
    return;
  }

  // Prepare steal opportunity for the next player
  state.steal = {
    available: true,
    amount: state.turnPoints,
    diceCount: state.dice.length === 0 ? 6 : state.dice.length,
    from: state.current,
  };

  cur.score += state.turnPoints;
  if (!cur.started) cur.started = true;

  if (cur.score >= state.target) {
    els.winnerTitle.textContent = `${cur.name} wins!`;
    els.winDialog.showModal();
    save();
    return;
  }
  els.msg.textContent = `Banked ${state.turnPoints}.`;
  endTurn(false, false);
}

function attemptSteal() {
  if (!(state.steal.available && !state.hasRolled && state.steal.from !== state.current)) return;
  const count = state.steal.diceCount || 6;
  // One roll to see if you can steal
  const rollVals = Array.from({ length: count }, () => Math.floor(Math.random() * 6) + 1);
  const diceObjs = rollVals.map(v => ({ value: v, selected: false }));
  state.dice = diceObjs;
  state.hasRolled = true;
  state.scoredThisRoll = false;

  if (!hasAnyScore(rollVals)) {
    els.msg.textContent = `Steal attempt Farkled with [${rollVals.join(',')}]. No points stolen.`;
    // steal consumed
    state.steal = { available: false, amount: 0, diceCount: 6, from: null };
    // Turn ends immediately on steal attempt
    endTurn(true, false);
    return;
  } else {
    // Successful steal: transfer the previous player's last banked amount
    const amount = state.steal.amount;
    const fromIdx = state.steal.from;
    state.players[fromIdx].score = Math.max(0, state.players[fromIdx].score - amount);
    state.players[state.current].score += amount;
    els.msg.textContent = `Successful steal! Gained ${amount} points from ${state.players[fromIdx].name}.`;
    state.steal = { available: false, amount: 0, diceCount: 6, from: null };
    // Continue the turn after a successful steal using current dice (player can set aside/roll normally)
    render();
    save();
  }
}

function endTurn(isFarkle, isPass) {
  if (isFarkle) {
    state.turnPoints = 0;
  } else if (isPass) {
    state.turnPoints = 0;
  }
  state.dice = [];
  state.hasRolled = false;
  state.scoredThisRoll = false;
  state.current = (state.current + 1) % 2;
  render();
  save();
}

// ---------- Dice rendering ----------
function dieSVG(value, selected) {
  // Return simple SVG with pips for value 1-6
  const pip = (cx, cy) => `<circle cx="${cx}" cy="${cy}" r="5"/>`;
  const centers = {
    1: [[35,35]],
    2: [[20,20],[50,50]],
    3: [[20,20],[35,35],[50,50]],
    4: [[20,20],[50,20],[20,50],[50,50]],
    5: [[20,20],[50,20],[35,35],[20,50],[50,50]],
    6: [[20,20],[50,20],[20,35],[50,35],[20,50],[50,50]],
  }[value] || [[35,35]];
  const fill = "#0f172a";
  const face = `
    <svg viewBox="0 0 70 70" aria-label="die ${value}" role="img">
      <rect x="3" y="3" width="64" height="64" rx="10" ry="10" fill="#ffffff" stroke="#cbd5e1" stroke-width="2"></rect>
      <g fill="${fill}">
        ${centers.map(([x,y]) => pip(x,y)).join('')}
      </g>
    </svg>`;
  return face;
}

// ---------- Scoring ----------
function scoreFor(dice) {
  if (!dice || dice.length === 0) return 0;
  const counts = countByFace(dice);
  const faces = Object.keys(counts).map(n => parseInt(n,10));

  // Straight 1-6
  const sorted = [...dice].sort((a,b)=>a-b);
  if (sorted.length === 6 && JSON.stringify(sorted) === JSON.stringify([1,2,3,4,5,6])) {
    return 1500;
  }
  // Two triplets
  if (faces.filter(f => counts[f] === 3).length === 2) {
    return 2500;
  }
  // Three pairs
  if (faces.filter(f => counts[f] === 2).length === 3) {
    return 1500;
  }

  let total = 0;
  for (const f of faces) {
    const c = counts[f];
    if (c >= 3) {
      const base = (f === 1) ? 1000 : f * 100;
      const mult = multiplier(c);
      total += base * mult;
    }
  }
  // Singles 1s and 5s (only if not used in a set of >=3)
  if ((counts[1] || 0) < 3) total += (counts[1] || 0) * 100;
  if ((counts[5] || 0) < 3) total += (counts[5] || 0) * 50;

  return total;
}
function hasAnyScore(values) {
  if (!values || values.length === 0) return false;
  const counts = countByFace(values);
  const sorted = [...values].sort((a,b)=>a-b);
  if (sorted.length === 6 && JSON.stringify(sorted) === JSON.stringify([1,2,3,4,5,6])) return true;
  if (Object.values(counts).filter(c => c === 3).length === 2) return true;
  if (Object.values(counts).filter(c => c === 2).length === 3) return true;
  if (values.includes(1) || values.includes(5)) return true;
  if (Object.values(counts).some(c => c >= 3)) return true;
  return false;
}
function countByFace(dice) {
  const m = {};
  for (const d of dice) m[d] = (m[d] || 0) + 1;
  return m;
}
function multiplier(c) {
  switch (c) {
    case 3: return 1;
    case 4: return 2;
    case 5: return 3;
    case 6: return 4;
    default: return 0;
  }
}

// ---------- PWA bits ----------
async function registerSW() {
  if ('serviceWorker' in navigator) {
    try {
      await navigator.serviceWorker.register('./sw.js');
    } catch (e) {
      console.warn('SW register failed', e);
    }
  }
}

init();
