// BoredBox: page features and the ten games
'use strict';

// Helpers
const $  = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// localStorage can be blocked (private mode), so every call is wrapped
const store = {
  get(key) { try { return localStorage.getItem(key); } catch (e) { return null; } },
  set(key, val) { try { localStorage.setItem(key, val); } catch (e) { /* ignore */ } },
  remove(key) { try { localStorage.removeItem(key); } catch (e) { /* ignore */ } }
};

// Dark / light theme (remembered)
const root = document.documentElement;
const themeBtn = $('#themeBtn');

function applyTheme(theme) {
  const dark = theme === 'dark';
  root.dataset.theme = theme;
  const label = dark ? 'Switch to light mode' : 'Switch to dark mode';
  themeBtn.title = label;
  themeBtn.setAttribute('aria-label', label);
  themeBtn.setAttribute('aria-pressed', String(dark));
  $('use', themeBtn).setAttribute('href', dark ? '#i-sun' : '#i-moon');   // icon shows the mode you'd switch to
}
applyTheme(root.dataset.theme === 'dark' ? 'dark' : 'light');
themeBtn.addEventListener('click', () => {
  const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
  applyTheme(next);
  store.set('bb-theme', next);
});

// Confetti (skipped when reduced motion is on)
function confetti() {
  if (reduceMotion()) return;
  const box = $('#confetti');
  const colors = ['#5B52C9', '#9FA8F5', '#CCCCFF', '#E0B3FF', '#F2A6D8'];
  for (let i = 0; i < 40; i++) {
    const piece = document.createElement('i');
    piece.style.cssText = `left:${Math.random() * 100}%;background:${colors[i % 5]};` +
      `animation-delay:${Math.random() * .4}s;--dx:${Math.random() * 160 - 80}px`;
    box.appendChild(piece);
    setTimeout(() => piece.remove(), 2400);
  }
}

// Game API: what every game can call.
// Each game registers itself like this: GAMES.id = { fmt, start(stage, api) }
// and start() returns a cleanup function that stops its timers.
const GAMES = {};
let currentId = null;
let cleanup = null;
let touched = false, finished = false;      // a game is "in progress" once you've played it and it hasn't ended yet
const inProgress = () => touched && !finished;

const api = {
  win() { confetti(); },
  say(text) { $('#msg').textContent = text; },
  // End-of-game panel inside the game area. kind is 'win' (green), 'loss' (red) or 'draw' (neutral).
  // The panel has its own Play again button, which works like the Restart button at the top.
  result(kind, detail = '', title) {
    finished = true; closeLeave();     // the game just ended, so there is nothing left to lose
    const stage = $('#stage');
    const old = $('.result', stage);
    if (old) old.remove();
    const box = document.createElement('div');
    box.className = 'result ' + kind;
    box.tabIndex = -1;
    box.setAttribute('aria-labelledby', 'result-title');
    box.innerHTML = '<p class="result-title" id="result-title"></p><p class="result-detail"></p>' +
      '<button class="btn" type="button">Play again</button>';
    $('.result-title', box).textContent = title || { win: 'You win!', loss: 'You lose', draw: "It's a draw" }[kind];
    $('.result-detail', box).textContent = detail;
    $('.result-detail', box).hidden = !detail;
    $('.btn', box).addEventListener('click', launch);
    stage.appendChild(box);
    $('#msg').classList.add('sr');           // the panel shows the result, the status line is kept for screen readers
    const a = document.activeElement;
    if (!a || a === document.body || a === modal || stage.contains(a)) box.focus();   // don't steal focus from Restart/Close
  },
  // Saves a personal best. higher=true means a bigger number is better. Returns true on a new best.
  score(id, value, higher = true) {
    const old = parseFloat(store.get('bb-best-' + id));
    if (isNaN(old) || (higher ? value > old : value < old)) {
      store.set('bb-best-' + id, String(value));
      showBests();
      return true;
    }
    return false;
  }
};

function bestText(id) {
  const v = store.get('bb-best-' + id);
  if (v === null) return '';
  const g = GAMES[id];
  if (g && g.wins) return 'Wins: ' + v;      // games where the score is a win count say "Wins", not "Best"
  return 'Best: ' + (g && g.fmt ? g.fmt(parseFloat(v)) : v);
}
// "Your best scores" list: same keys and number formats as the cards, in the order of the cards
function resultText(id) {
  const v = parseFloat(store.get('bb-best-' + id));
  if (isNaN(v)) return '';
  const g = GAMES[id];
  if (g && g.wins) return v + (v === 1 ? ' win' : ' wins');
  return g && g.fmt ? g.fmt(v) : String(v);
}
function renderScores() {
  const rows = $('#score-rows');
  rows.textContent = '';
  $('#scores-status').textContent = '';
  $$('.card[data-game]').forEach(card => {
    const tr = document.createElement('tr'), th = document.createElement('th'), td = document.createElement('td');
    const txt = resultText(card.dataset.game);
    th.scope = 'row'; th.textContent = $('h3', card).textContent;
    td.textContent = txt || 'No best yet.';
    td.className = txt ? '' : 'none';
    tr.append(th, td);
    rows.append(tr);
  });
}
function showBests() {
  renderScores();
  $$('[data-best]').forEach(el => { el.textContent = bestText(el.dataset.best); });
  if (currentId) $('#modal-best').textContent = bestText(currentId) ||
    (GAMES[currentId].wins ? 'No wins yet. Go get one!' : 'No best score yet. Go set one!');
}

// Difficulty for the games that play against the computer (remembered)
let level = store.get('bb-level') === 'easy' ? 'easy' : 'hard';
function syncLevel() {
  $$('#level [data-level]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.level === level)));
}

// Game modal
const modal = $('#modal');
const leaveDlg = $('#leave-dialog');
const closeLeave = () => { if (leaveDlg.open) leaveDlg.close(); };   // quiet close, used when the game ends, restarts or closes

// Remember that the player has touched the game, so a stray backdrop click can ask first
function watchStage(el) {
  el.addEventListener('pointerdown', () => { touched = true; });
  el.addEventListener('keydown', e => { if (e.key !== 'Tab' && e.key !== 'Escape') touched = true; });
}
function launch() {                       // (re)starts the current game
  if (cleanup) { cleanup(); cleanup = null; }
  // Swap in a fresh, empty stage so click handlers from the previous game can't keep running
  const stage = $('#stage').cloneNode(false);
  $('#stage').replaceWith(stage);
  watchStage(stage);
  touched = false; finished = false;
  closeLeave();
  $('#msg').classList.remove('sr');
  api.say('');
  cleanup = GAMES[currentId].start(stage, api) || null;
}
function openGame(id) {
  currentId = id;
  $('#modal-title').textContent = $(`.card[data-game="${id}"] h3`).textContent;
  $('#modal-how').textContent = GAMES[id].how;
  $('#level').hidden = !GAMES[id].difficulty;
  syncLevel();
  showBests();
  modal.showModal();
  launch();
}
$('#grid').addEventListener('click', e => {
  const btn = e.target.closest('[data-play]');
  if (btn) openGame(btn.dataset.play);
});
// Leave / restart confirmation: a second dialog on top of the game window, only for a game in progress
let leaveRun = () => modal.close(), leaveFrom = $('#close');
const LEAVE_TEXT = {
  close:   { title: 'Leave this game?',   text: 'Your progress in this game will be lost.', keep: 'Keep playing', ok: 'Leave game' },
  restart: { title: 'Restart this game?', text: 'Your progress in this game will be lost.', keep: 'Keep playing', ok: 'Restart' },
  reset:   { title: 'Reset all scores?',  text: 'Your saved best scores will be erased.',   keep: 'Keep scores',  ok: 'Reset' }
};
// kind picks the wording; run is what the confirm button does; from is where focus returns on "keep"
function askLeave(kind, run, from) {
  const t = LEAVE_TEXT[kind];
  leaveRun = run || (kind === 'restart' ? launch : () => modal.close());
  leaveFrom = from || (kind === 'restart' ? $('#restart') : $('#close'));
  $('#leave-title').textContent = t.title;
  $('#leave-text').textContent = t.text;
  $('#keep').textContent = t.keep;
  $('#leave').textContent = t.ok;
  leaveDlg.showModal();
  $('#keep').focus();
}
function keepPlaying() { closeLeave(); leaveFrom.focus(); }   // closes only the confirmation
function requestClose() { if (inProgress()) askLeave('close'); else modal.close(); }
function requestRestart() { if (inProgress()) askLeave('restart'); else launch(); }
$('#restart').addEventListener('click', requestRestart);
$('#close').addEventListener('click', requestClose);
modal.addEventListener('click', e => { if (e.target === modal) requestClose(); });   // click on the backdrop
modal.addEventListener('keydown', e => {                                             // Esc
  if (e.key === 'Escape') { e.preventDefault(); requestClose(); }
});
modal.addEventListener('cancel', e => {                                              // Esc fallback
  if (inProgress()) e.preventDefault();
  requestClose();
});
$('#keep').addEventListener('click', keepPlaying);
leaveDlg.addEventListener('click', e => { if (e.target === leaveDlg) keepPlaying(); });   // backdrop of the confirmation
leaveDlg.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); keepPlaying(); } });
leaveDlg.addEventListener('cancel', e => { e.preventDefault(); keepPlaying(); });
$('#leave').addEventListener('click', () => {
  closeLeave();
  leaveRun();
});
// Changing the difficulty restarts the game, so a game in progress asks first
$('#level').addEventListener('click', e => {
  const btn = e.target.closest('[data-level]');
  if (!btn || btn.dataset.level === level) return;
  const next = btn.dataset.level;
  const apply = () => { level = next; store.set('bb-level', next); syncLevel(); launch(); };
  if (inProgress()) askLeave('restart', apply, btn); else apply();
});
modal.addEventListener('close', () => {                                              // Esc, Close, or backdrop
  if (cleanup) { cleanup(); cleanup = null; }
  $('#stage').innerHTML = '';
  closeLeave();
  currentId = null;
  showBests();                                                                        // keep the cards and the scores list up to date
});

// Reset all best scores (asks first, using the same small dialog)
$('#reset-scores').addEventListener('click', () => {
  askLeave('reset', () => {
    $$('.card[data-game]').forEach(card => store.remove('bb-best-' + card.dataset.game));
    showBests();
    $('#scores-status').textContent = 'All best scores were reset.';
  }, $('#reset-scores'));
});
window.addEventListener('storage', showBests);                                        // scores changed in another tab

// Random game button
$('#randomBtn').addEventListener('click', () => {
  const ids = $$('.card').map(c => c.dataset.game);
  openGame(ids[Math.floor(Math.random() * ids.length)]);
});

// Category filter + search (animated)
let category = 'All';
let query = '';

function applyFilter() {
  let shown = 0;
  $$('.card').forEach(card => {
    const match = (category === 'All' || card.dataset.cat === category) &&
                  card.dataset.name.toLowerCase().includes(query);
    if (match) {
      shown++;
      card.hidden = false;
      void card.offsetWidth;              // let the browser register the change so the fade-in plays
      card.classList.remove('out');
    } else if (!card.hidden) {
      card.classList.add('out');          // fade out first, then remove from layout
      setTimeout(() => { if (card.classList.contains('out')) card.hidden = true; }, 260);
    }
  });
  $('#empty').hidden = shown > 0;         // "no games found" empty state
}
$('#chips').addEventListener('click', e => {
  const chip = e.target.closest('.chip');
  if (!chip) return;
  category = chip.dataset.filter;
  $$('.chip').forEach(c => {
    const on = c === chip;
    c.classList.toggle('is-on', on);
    c.setAttribute('aria-pressed', String(on));
  });
  applyFilter();
});
$('#search').addEventListener('input', e => { query = e.target.value.trim().toLowerCase(); applyFilter(); });

// Active nav link while scrolling
const links = $$('nav a[href^="#"]');
const spy = new IntersectionObserver(entries => {
  entries.forEach(entry => {
    if (!entry.isIntersecting) return;
    links.forEach(a => {
      if (a.getAttribute('href') === '#' + entry.target.id) a.setAttribute('aria-current', 'true');
      else a.removeAttribute('aria-current');
    });
  });
}, { rootMargin: '-40% 0px -55% 0px' });
['games', 'scores', 'about'].forEach(id => spy.observe(document.getElementById(id)));

// Back-to-top button
const toTop = $('#toTop');
addEventListener('scroll', () => { toTop.hidden = scrollY < 500; }, { passive: true });
toTop.addEventListener('click', () => scrollTo({ top: 0, behavior: reduceMotion() ? 'auto' : 'smooth' }));

// Tic Tac Toe preview in the hero: it replays two short games in a loop
const heroCells = $$('#heroBoard i');
const heroGames = [[4, 0, 2, 1, 6], [0, 1, 4, 2, 8]];     // cell numbers in order, X goes first
const heroWins = [[2, 4, 6], [0, 4, 8]];
let heroGame = 0, heroStep = 0;
function heroDraw(upTo) {
  heroCells.forEach(cell => { cell.textContent = ''; cell.className = ''; });
  heroGames[heroGame].slice(0, upTo).forEach((cell, n) => { heroCells[cell].textContent = n % 2 ? 'O' : 'X'; });
  if (upTo === 5) heroWins[heroGame].forEach(cell => heroCells[cell].classList.add('win'));
}
if (reduceMotion()) heroDraw(5);                           // reduced motion: just show a finished game
else setInterval(() => {
  heroStep++;
  if (heroStep > 8) { heroStep = 0; heroGame = 1 - heroGame; }   // hold the finished board for a moment, then switch
  heroDraw(Math.min(heroStep, 5));
}, 700);
$('#heroBoard').addEventListener('click', () => openGame('ttt'));


// Shared helper: tracks timers so a game can stop them all on Close/Restart
function timerBag() {
  const ids = [];
  return {
    after(fn, ms) { const id = setTimeout(fn, ms); ids.push(id); return id; },
    every(fn, ms) { const id = setInterval(fn, ms); ids.push(id); return id; },
    clear() { ids.forEach(id => { clearTimeout(id); clearInterval(id); }); ids.length = 0; }
  };
}
const rand = n => Math.floor(Math.random() * n);

// Tic Tac Toe (you are X, the computer is O)
// The computer uses minimax, but plays a random move some of the time so it
// can be beaten: 25% on Hard, 50% on Easy. Best score = total wins.
GAMES.ttt = {
  wins: true,
  difficulty: true,
  how: 'You are X. Get three in a row before the computer does.',
  start(stage, api) {
    const T = timerBag();
    const LINES = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
    let board = Array(9).fill(''), over = false, busy = false, line = [];

    stage.innerHTML = '<div class="board3">' +
      Array.from({ length: 9 }, (_, i) => `<button class="cell" data-i="${i}"></button>`).join('') + '</div>';
    const cells = $$('.cell', stage);
    api.say('Your turn (X)');

    // returns 'X', 'O', 'draw' or null (game still going)
    const winner = bd => {
      for (const [a, b, c] of LINES) if (bd[a] && bd[a] === bd[b] && bd[a] === bd[c]) return bd[a];
      return bd.includes('') ? null : 'draw';
    };
    // minimax: +1 = good for the computer (O), -1 = good for you (X)
    function minimax(bd, turn) {
      const w = winner(bd);
      if (w) return w === 'O' ? 1 : w === 'X' ? -1 : 0;
      let best = turn === 'O' ? -2 : 2;
      bd.forEach((v, i) => {
        if (v) return;
        bd[i] = turn;
        const s = minimax(bd, turn === 'O' ? 'X' : 'O');
        bd[i] = '';
        best = turn === 'O' ? Math.max(best, s) : Math.min(best, s);
      });
      return best;
    }
    function computerMove() {
      const free = board.map((v, i) => v ? -1 : i).filter(i => i >= 0);
      if (Math.random() < (level === 'easy' ? 0.5 : 0.25)) return free[rand(free.length)];   // deliberate mistake
      let top = -2, moves = [];
      free.forEach(i => {
        board[i] = 'O';
        const s = minimax(board, 'X');
        board[i] = '';
        if (s > top) { top = s; moves = [i]; } else if (s === top) moves.push(i);
      });
      return moves[rand(moves.length)];
    }
    function render() {                 // update in place so keyboard focus is not lost
      cells.forEach((c, i) => {
        c.textContent = board[i];
        c.className = 'cell' + (board[i] ? ' ' + board[i].toLowerCase() : '') +        // x / o colors
          (line.includes(i) ? (board[i] === 'X' ? ' win' : ' lose') : '');             // winning line
        c.disabled = over || !!board[i];
        c.setAttribute('aria-label', `Square ${i + 1}, ${board[i] || 'empty'}${line.includes(i) ? ', in the winning line' : ''}`);
      });
    }
    function finish(w) {
      over = true;
      if (w !== 'draw') line = LINES.find(([a, b, c]) => board[a] && board[a] === board[b] && board[a] === board[c]);
      render();
      if (w === 'X') {
        api.say('You win!'); api.win();
        const wins = (parseFloat(store.get('bb-best-ttt')) || 0) + 1;
        api.score('ttt', wins);
        api.result('win', `${wins} ${wins === 1 ? 'win' : 'wins'} in total.`);
      } else if (w === 'O') {
        api.say('Computer wins.');
        api.result('loss', 'The computer got three in a row.');
      } else {
        api.say("It's a draw");
        api.result('draw', 'Nobody got three in a row.');
      }
    }
    stage.addEventListener('click', e => {
      const c = e.target.closest('.cell');
      if (!c || over || busy || board[c.dataset.i]) return;
      board[c.dataset.i] = 'X';
      render();
      const w = winner(board);
      if (w) return finish(w);
      busy = true; api.say('Computer is thinking…');
      T.after(() => {
        board[computerMove()] = 'O';
        busy = false; render();
        const w2 = winner(board);
        if (w2) finish(w2); else api.say('Your turn (X)');
      }, 450);
    });
    render();
    return () => T.clear();
  }
};

// Whack a Mole (20 seconds, moles speed up)
// Goal: score 12 or more to win (confetti!).
// Works with taps: no hover needed.
const MOLE = '<span class="mole" aria-hidden="true"><svg viewBox="0 0 64 64" focusable="false">' +
  '<ellipse cx="32" cy="46" rx="24" ry="22" fill="#7A5A4A"/>' +
  '<circle cx="12" cy="28" r="6" fill="#7A5A4A"/><circle cx="52" cy="28" r="6" fill="#7A5A4A"/>' +
  '<circle cx="12" cy="28" r="3" fill="#F2A6D8"/><circle cx="52" cy="28" r="3" fill="#F2A6D8"/>' +
  '<ellipse cx="32" cy="50" rx="14" ry="11" fill="#B08C78"/>' +
  '<circle cx="22" cy="38" r="3.2" fill="#2A2468"/><circle cx="42" cy="38" r="3.2" fill="#2A2468"/>' +
  '<circle cx="23" cy="37" r="1.1" fill="#fff"/><circle cx="43" cy="37" r="1.1" fill="#fff"/>' +
  '<ellipse cx="32" cy="45" rx="5" ry="3.6" fill="#F2A6D8"/>' +
  '<path d="M26 53q6 4 12 0" fill="none" stroke="#2A2468" stroke-width="2" stroke-linecap="round"/></svg></span>';

GAMES.mole = {
  fmt: v => v + (v === 1 ? ' pt' : ' pts'),
  how: 'Press Start, then tap each mole as it pops up. Get 12 points in 20 seconds.',
  start(stage, api) {
    const T = timerBag();
    stage.innerHTML =
      '<div class="game-info"><span>Time: <b id="mt">20</b></span><span>Score: <b id="ms">0</b> (goal: 12)</span></div>' +
      '<div class="mole-grid">' + Array.from({ length: 9 }, (_, i) => `<button class="hole" aria-label="Hole ${i + 1}">${MOLE}</button>`).join('') + '</div>' +
      '<div class="center"><button class="btn" id="go" type="button" aria-busy="false">Start</button></div>';
    const holes = $$('.hole', stage), go = $('#go', stage);
    let score = 0, left = 20, up = -1, playing = false;
    api.say('Score 12 or more to win confetti. Press Start!');

    function show(i) {
      holes.forEach((h, k) => {
        h.classList.toggle('up', k === i);
        if (k === i) h.classList.remove('hit', 'miss');
        h.setAttribute('aria-label', k === i ? 'Mole! Whack it' : `Hole ${k + 1}`);
      });
      up = i;
    }
    function tick() {                    // a new mole pops up; the pause shrinks as time runs out
      if (!playing) return;
      let i; do { i = rand(9); } while (i === up);
      show(i);
      T.after(tick, Math.max(450, 850 - (20 - left) * 20));
    }
    function flash(h, cls) {             // short hit / miss animation on one hole
      h.classList.remove('hit', 'miss'); void h.offsetWidth;
      h.classList.add(cls);
      T.after(() => h.classList.remove(cls), 320);
    }
    function end() {
      playing = false; T.clear(); show(-1); go.hidden = true;     // the result panel has its own Play again button
      holes.forEach(h => h.classList.remove('hit', 'miss'));
      const isBest = api.score('mole', score);
      api.say(`Time's up! ${score} ${score === 1 ? 'point' : 'points'}${isBest ? ' (new best!)' : ''}${score >= 12 ? '' : '. Score 12+ to win confetti!'}`);
      if (score >= 12) api.win();
      api.result(score >= 12 ? 'win' : 'loss', `${score} ${score === 1 ? 'point' : 'points'}. Goal: 12.${isBest ? ' New best!' : ''}`,
        score >= 12 ? 'You win!' : 'Not this time');
    }
    go.addEventListener('click', () => {
      if (playing) return;               // the button stays readable while playing, so ignore extra clicks
      score = 0; left = 20; playing = true;
      $('#ms', stage).textContent = 0; $('#mt', stage).textContent = left;
      go.classList.add('is-running'); go.setAttribute('aria-busy', 'true'); go.textContent = 'Playing…';
      api.say('Go');
      tick();
      T.every(() => { left--; $('#mt', stage).textContent = left; if (left <= 0) end(); }, 1000);
    });
    $('.mole-grid', stage).addEventListener('click', e => {
      const h = e.target.closest('.hole');
      if (!playing || !h) return;
      if (holes.indexOf(h) !== up) { flash(h, 'miss'); return; }            // missed: shake + red flash, score stays the same
      score++; $('#ms', stage).textContent = score; show(-1); flash(h, 'hit');
    });
    return () => { playing = false; T.clear(); };
  }
};

// Shared helper: reacts instantly to touch/click (pointerdown) and to Space/Enter
function onPress(el, fn) {
  el.addEventListener('pointerdown', e => { e.preventDefault(); fn(); });
  el.addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!e.repeat) fn(); } });
  el.addEventListener('keyup', e => { if (e.key === ' ') e.preventDefault(); });
}

// On the Dot (stop the clock at the target time)
// 5 rounds. The clock is visible for 2 seconds, then it hides,
// so you have to keep counting in your head!
// Score = total seconds you were off (lower is better).
GAMES.dot = {
  fmt: v => v.toFixed(2) + 's off',
  how: 'Press Start, then Stop the clock at the target second. It hides after 2 seconds.',
  start(stage, api) {
    const T = timerBag(), ROUNDS = 5;
    const targets = Array.from({ length: ROUNDS }, () => 2 + rand(5));      // 2 to 6 seconds
    stage.innerHTML =
      '<div class="game-info"><span>Round: <b id="rd">1</b>/5</span><span>Total off: <b id="tot">0.00</b>s</span></div>' +
      `<div class="dot-target" id="tg">Stop at ${targets[0]}.00s</div>` +
      '<div class="dot-clock" id="ck">0.00</div>' +
      '<button class="btn dot-btn" id="bt" type="button">Start</button>' +
      '<ol class="times" id="tl" aria-label="Round results"></ol>';
    const ck = $('#ck', stage), bt = $('#bt', stage);
    let state = 'idle', round = 0, t0 = 0, total = 0;
    api.say('The clock hides after 2 seconds, so count in your head.');

    function press() {
      if (state === 'idle') {                                   // start the clock
        state = 'running'; t0 = performance.now();
        bt.textContent = 'STOP';
        bt.classList.add('is-running'); bt.setAttribute('aria-busy', 'true');
        T.every(() => {
          const el = (performance.now() - t0) / 1000;
          ck.textContent = el < 2 ? el.toFixed(2) : '?.??';
        }, 30);
      } else if (state === 'running') {                         // stop the clock
        const el = (performance.now() - t0) / 1000;
        T.clear(); ck.textContent = el.toFixed(2);
        bt.classList.remove('is-running'); bt.setAttribute('aria-busy', 'false');
        const err = Math.abs(el - targets[round]);
        total += err;
        $('#tot', stage).textContent = total.toFixed(2);
        const li = document.createElement('li');
        li.textContent = `Target ${targets[round]}.00s, you stopped at ${el.toFixed(2)}s (${err.toFixed(2)}s off)`;
        $('#tl', stage).appendChild(li);
        round++;
        if (round === ROUNDS) {
          state = 'done'; bt.hidden = true;
          const final = Math.round(total * 100) / 100;
          const isBest = api.score('dot', final, false);
          api.say(`Total: ${final.toFixed(2)}s off${isBest ? ' (new best!)' : ''}.`);
          if (final <= 0.75) api.win();
          api.result(final <= 0.75 ? 'win' : 'loss', `Total: ${final.toFixed(2)}s off. Goal: 0.75s or less.${isBest ? ' New best!' : ''}`,
            final <= 0.75 ? 'You win!' : 'Not this time');
        } else {
          state = 'idle'; bt.textContent = 'Next round';
          $('#rd', stage).textContent = round + 1;
          $('#tg', stage).textContent = `Stop at ${targets[round]}.00s`;
          api.say(err < 0.1 ? 'Right on target.' : `${err.toFixed(2)}s off..`);
        }
      }
    }
    onPress(bt, press);
    return () => T.clear();
  }
};

// Wobble Tower (canvas)
// A block slides left and right. Drop it on the tower: any
// overhang is sliced off, so the tower gets narrower.
GAMES.stack = {
  fmt: v => v + (v === 1 ? ' block' : ' blocks'),
  how: 'Press Start, then Drop to stack the block. Anything that overhangs is cut off.',
  start(stage, api) {
    stage.innerHTML = '<canvas class="cv" width="320" height="420" aria-label="Wobble Tower: stack the sliding blocks"></canvas>' +
      '<div class="center"><button class="btn" id="drop" type="button">Start</button></div>';
    const c = $('.cv', stage).getContext('2d'), H = 22, BASE = 396, btn = $('#drop', stage);
    let blocks, cur, dir, speed, over, started, camY, pieces, raf;
    const color = i => `hsl(${255 + (i * 7) % 50} 62% ${42 + (i % 6) * 4}%)`;

    function reset() {
      blocks = [{ x: 80, w: 160 }]; cur = { x: 0, w: 160 };
      dir = 1; speed = 2; over = false; started = false; camY = 0; pieces = [];
      api.say('Press Start when you are ready.');
    }
    function begin() {                     // the block waits until Start is pressed
      started = true; btn.textContent = 'Drop block';
      api.say('Tap Drop (or press Space) to stack!');
    }
    function draw() {
      const g = c.createLinearGradient(0, 0, 0, 420);
      g.addColorStop(0, '#CCCCFF'); g.addColorStop(1, '#F5F4FF');
      c.fillStyle = g; c.fillRect(0, 0, 320, 420);
      blocks.forEach((b, i) => { c.fillStyle = color(i); c.fillRect(b.x, BASE - i * H + camY, b.w, H - 2); });
      if (!over) { c.fillStyle = color(blocks.length); c.fillRect(cur.x, BASE - blocks.length * H + camY, cur.w, H - 2); }
      pieces.forEach(p => { p.vy += 0.6; p.y += p.vy; c.fillStyle = p.col; c.fillRect(p.x, p.y, p.w, H - 2); });
      pieces = pieces.filter(p => p.y < 480);
      c.fillStyle = '#2A2468'; c.font = '700 20px Poppins, sans-serif';
      c.fillText('Height: ' + (blocks.length - 1), 12, 28);
      if (!started) {                                            // waiting for Start
        c.fillStyle = 'rgba(42, 36, 104, .6)'; c.fillRect(0, 0, 320, 420);
        c.fillStyle = '#fff'; c.textAlign = 'center'; c.fillText('Press Start', 160, 214); c.textAlign = 'start';
      }
    }
    function loop() {
      if (started && !over) {
        cur.x += dir * speed;
        if (cur.x + cur.w > 320) { cur.x = 320 - cur.w; dir = -1; }
        if (cur.x < 0) { cur.x = 0; dir = 1; }
      }
      camY += (Math.max(0, (blocks.length - 8) * H) - camY) * 0.1;   // camera follows the tower up
      draw();
      raf = requestAnimationFrame(loop);
    }
    function drop() {
      if (!started || over) return;
      const p = blocks[blocks.length - 1], sy = BASE - blocks.length * H + camY;
      let x = cur.x; const w = cur.w;
      if (Math.abs(x - p.x) < 4) x = p.x;                        // close enough = perfect
      const L = Math.max(x, p.x), R = Math.min(x + w, p.x + p.w), ov = R - L;
      const col = color(blocks.length);
      if (ov <= 0) {                                             // missed completely
        pieces.push({ x, y: sy, w, vy: 0, col });
        over = true; btn.hidden = true;
        const n = blocks.length - 1;
        const isBest = n > 0 && api.score('stack', n);
        api.say(`Game over! ${n} blocks${isBest ? ' (new best!)' : ''}.`);
        if (n >= 10) api.win();
        api.result(n >= 10 ? 'win' : 'loss', `Tower height: ${n} ${n === 1 ? 'block' : 'blocks'}. Goal: 10.${isBest ? ' New best!' : ''}`,
          n >= 10 ? 'You win!' : 'Game over');
        return;
      }
      if (x < L) pieces.push({ x, y: sy, w: L - x, vy: 0, col });          // slice left overhang
      if (x + w > R) pieces.push({ x: R, y: sy, w: x + w - R, vy: 0, col }); // slice right overhang
      blocks.push({ x: L, w: ov });
      api.say(ov === p.w ? 'Perfect drop.' : 'Good drop.');
      dir = -dir; cur = { x: dir > 0 ? 0 : 320 - ov, w: ov };
      speed = Math.min(6, 2 + (blocks.length - 1) * 0.12);
    }
    const onKey = e => { if (e.code === 'Space' && e.target.tagName !== 'BUTTON') { e.preventDefault(); drop(); } };
    btn.addEventListener('click', () => { if (started) drop(); else begin(); });
    $('.cv', stage).addEventListener('pointerdown', drop);
    document.addEventListener('keydown', onKey);
    reset(); loop();
    return () => { cancelAnimationFrame(raf); document.removeEventListener('keydown', onKey); };
  }
};

// Mini Minesweeper (8x8, 10 mines)
// First click is always safe. Right-click or the Flag mode
// button places flags, so it works on touch screens too.
GAMES.mines = {
  fmt: v => v + 's',
  how: 'Open every square without a mine. A number shows how many mines touch it.',
  start(stage, api) {
    const T = timerBag(), N = 8, M = 10;
    stage.innerHTML =
      '<div class="game-info"><span>Mines: <b id="ml">10</b></span><span>Time: <b id="tm">0</b>s</span>' +
      '<button class="btn btn-ghost btn-sm" id="fm" type="button" aria-pressed="false">Flag mode: off</button></div>' +
      '<div class="msgrid">' + Array.from({ length: N * N }, (_, i) => `<button class="ms" data-i="${i}"></button>`).join('') + '</div>';
    const cells = $$('.ms', stage);
    const mine = Array(N * N).fill(false), open = Array(N * N).fill(false), flag = Array(N * N).fill(false);
    let adj = [], started = false, over = false, flagMode = false, secs = 0, opened = 0;
    api.say('Tap a square to start. Your first click is safe.');

    const near = i => {
      const r = Math.floor(i / N), c = i % N, out = [];
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        const R = r + dr, C = c + dc;
        if ((dr || dc) && R >= 0 && R < N && C >= 0 && C < N) out.push(R * N + C);
      }
      return out;
    };
    function placeMines(safe) {                       // never on the first click or its neighbours
      const ban = [safe, ...near(safe)];
      for (let n = 0; n < M;) { const i = rand(N * N); if (!mine[i] && !ban.includes(i)) { mine[i] = true; n++; } }
      adj = mine.map((_, i) => near(i).filter(j => mine[j]).length);
    }
    // Mine and flag are drawn, not text, so they look the same in light and dark mode
    const MINE = '<span class="mine" aria-hidden="true"></span>';
    const FLAG = '<svg class="flag" viewBox="0 0 16 16" aria-hidden="true"><path class="pole" d="M4 2v12M2.5 14h6"/><path class="cloth" d="M4 2l8 3.5L4 9z"/></svg>';
    function render() {
      cells.forEach((el, i) => {
        let cls = 'ms', html = '';
        if (open[i]) {
          cls += ' open';
          if (mine[i]) { cls += ' boom'; html = MINE; }              // the mine that was clicked
          else if (adj[i]) { cls += ' n' + adj[i]; html = adj[i]; }
        }
        else if (flag[i]) html = FLAG;
        else if (over && mine[i]) html = MINE;                       // other mines after a loss
        el.className = cls; el.innerHTML = html;
        el.setAttribute('aria-label', open[i] ? (mine[i] ? 'Mine' : adj[i] + ' mines nearby') : flag[i] ? 'Flagged' : 'Hidden');
      });
      $('#ml', stage).textContent = M - flag.filter(Boolean).length;
    }
    function flood(start) {                           // opens empty areas automatically
      const st = [start];
      while (st.length) {
        const k = st.pop();
        if (open[k] || flag[k]) continue;
        open[k] = true; opened++;
        if (adj[k] === 0) near(k).forEach(j => { if (!open[j]) st.push(j); });
      }
    }
    function toggleFlag(i) { if (!over && !open[i]) { flag[i] = !flag[i]; render(); } }
    function reveal(i) {
      if (over || flag[i] || open[i]) return;
      if (!started) { started = true; placeMines(i); T.every(() => { secs++; $('#tm', stage).textContent = secs; }, 1000); }
      if (mine[i]) {
        open[i] = true; over = true; T.clear(); render();
        api.say('You hit a mine.');
        api.result('loss', 'You hit a mine.');
        return;
      }
      flood(i);
      if (opened === N * N - M) {
        over = true; T.clear();
        mine.forEach((m, k) => { if (m) flag[k] = true; });
        render();
        const isBest = api.score('mines', secs, false);
        api.say(`Cleared in ${secs}s!${isBest ? ' New best!' : ''}`); api.win();
        api.result('win', `Board cleared in ${secs}s.${isBest ? ' New best!' : ''}`);
        return;
      }
      render();
    }
    stage.addEventListener('click', e => {
      const el = e.target.closest('.ms');
      if (!el) return;
      flagMode ? toggleFlag(+el.dataset.i) : reveal(+el.dataset.i);
    });
    stage.addEventListener('contextmenu', e => {      // right-click = flag
      const el = e.target.closest('.ms');
      if (el) { e.preventDefault(); toggleFlag(+el.dataset.i); }
    });
    $('#fm', stage).addEventListener('click', e => {
      flagMode = !flagMode;
      e.target.textContent = 'Flag mode: ' + (flagMode ? 'on' : 'off');
      e.target.setAttribute('aria-pressed', String(flagMode));
    });
    render();
    return () => T.clear();
  }
};

// Find & Match (8 pairs). Best = fewest moves.
GAMES.match = {
  fmt: v => v + (v === 1 ? ' move' : ' moves'),
  how: 'Flip two cards at a time and find all 8 pairs in as few moves as you can.',
  start(stage, api) {
    const T = timerBag(), E = ['●', '■', '▲', '◆', '★', '✚', '♠', '♣'];
    const deck = [...E, ...E].map(e => [Math.random(), e]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
    stage.innerHTML =
      '<div class="game-info"><span>Moves: <b id="mv">0</b></span><span>Time: <b id="tm">0</b>s</span></div>' +
      '<div class="mgrid">' + deck.map((_, i) => `<button class="mcard" data-i="${i}" aria-label="Card ${i + 1}, face down">?</button>`).join('') + '</div>';
    const cards = $$('.mcard', stage);
    let open = [], moves = 0, found = 0, lock = false, secs = 0, started = false;
    api.say('Flip two cards to find a pair.');

    const face = (i, up) => {
      cards[i].textContent = up ? deck[i] : '?';
      cards[i].classList.toggle('up', up);
      cards[i].setAttribute('aria-label', up ? `Card ${i + 1}, ${deck[i]}` : `Card ${i + 1}, face down`);
    };
    stage.addEventListener('click', e => {
      const el = e.target.closest('.mcard');
      if (!el || lock) return;
      const i = +el.dataset.i;
      if (open.includes(i) || el.disabled) return;
      if (!started) { started = true; T.every(() => { secs++; $('#tm', stage).textContent = secs; }, 1000); }
      face(i, true); open.push(i);
      if (open.length < 2) return;
      moves++; $('#mv', stage).textContent = moves;
      const [a, b] = open;
      if (deck[a] === deck[b]) {
        [a, b].forEach(k => { cards[k].classList.add('done'); cards[k].disabled = true; });
        open = []; found++;
        if (found === 8) {
          T.clear();
          const isBest = api.score('match', moves, false);
          api.say(`You matched them all in ${moves} moves!${isBest ? ' New best!' : ''}`); api.win();
          api.result('win', `All 8 pairs in ${moves} moves.${isBest ? ' New best!' : ''}`);
        }
      } else {
        lock = true;
        T.after(() => { face(a, false); face(b, false); open = []; lock = false; }, 700);
      }
    });
    return () => T.clear();
  }
};

// 4 in a Row. You = dark discs, computer = hot pink
// Computer: win if it can, block you, avoid giving you a win,
// otherwise prefer the middle columns.
GAMES.four = {
  wins: true,
  difficulty: true,
  how: 'Tap a column to drop a disc. Connect four before the computer does.',
  start(stage, api) {
    const T = timerBag(), R = 6, C = 7;
    const b = Array.from({ length: R }, () => Array(C).fill(0));
    let over = false, busy = false, winCells = null;
    stage.innerHTML = '<div class="fgrid">' + Array.from({ length: C }, (_, c) =>
      `<button class="fcol" data-c="${c}" aria-label="Drop a disc in column ${c + 1}">` +
      '<span class="disc"></span>'.repeat(R) + '</button>').join('') + '</div>';
    const cols = $$('.fcol', stage);
    api.say('You are the dark discs and the computer is pink. Tap a column!');

    const render = () => cols.forEach((bt, c) => {
      $$('.disc', bt).forEach((d, r) => {
        const hit = winCells && winCells.some(([wr, wc]) => wr === r && wc === c);
        d.className = 'disc' + (b[r][c] ? ' p' + b[r][c] : '') +
          (winCells ? (hit ? ' hl ' + (b[r][c] === 1 ? 'hl-win' : 'hl-lose') : ' dim') : '');
      });
      bt.disabled = over || b[0][c] !== 0;
    });
    const drop = (c, p) => { for (let r = R - 1; r >= 0; r--) if (!b[r][c]) { b[r][c] = p; return r; } return -1; };
    // Returns the four winning cells as [row, col] pairs, or null if player p has no four in a row
    const won = p => {
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++)
        for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
          const cells = [];
          while (cells.length < 4) {
            const rr = r + dr * cells.length, cc = c + dc * cells.length;
            if (rr < 0 || rr >= R || cc < 0 || cc >= C || b[rr][cc] !== p) break;
            cells.push([rr, cc]);
          }
          if (cells.length === 4) return cells;
        }
      return null;
    };
    function ai() {
      const ok = [...Array(C).keys()].filter(c => !b[0][c]);
      if (level === 'easy' && Math.random() < 0.5) return ok[rand(ok.length)];   // Easy: random legal move half the time
      for (const p of [2, 1]) for (const c of ok) {              // 1) win now, 2) block your win
        const r = drop(c, p), w = won(p); b[r][c] = 0;
        if (w) return c;
      }
      const safe = ok.filter(c => {                               // 3) avoid setting up your win
        const r = drop(c, 2); let bad = false;
        if (r > 0) { const r2 = drop(c, 1); bad = won(1); b[r2][c] = 0; }
        b[r][c] = 0; return !bad;
      });
      return (safe.length ? safe : ok).map(c => [Math.abs(3 - c) + Math.random() * 2.5, c]).sort((x, y) => x[0] - y[0])[0][1];
    }
    function finish(text, kind, detail) {
      over = true;
      winCells = kind === 'win' ? won(1) : kind === 'loss' ? won(2) : null;   // highlight the winning four
      render(); api.say(text);
      if (kind === 'win') {
        api.win();
        const wins = (parseFloat(store.get('bb-best-four')) || 0) + 1;
        api.score('four', wins);
        detail = `${wins} ${wins === 1 ? 'win' : 'wins'} in total.`;
      }
      api.result(kind, detail);
    }
    stage.addEventListener('click', e => {
      const bt = e.target.closest('.fcol');
      if (!bt || over || busy) return;
      if (drop(+bt.dataset.c, 1) < 0) return;
      render();
      if (won(1)) return finish('Four in a row. You win!', 'win');
      if (b[0].every(Boolean)) return finish("It's a draw", 'draw', 'The board is full.');
      busy = true; api.say('Computer is thinking…');
      T.after(() => {
        drop(ai(), 2); busy = false; render();
        if (won(2)) finish('Computer wins.', 'loss', 'The computer connected four.');
        else if (b[0].every(Boolean)) finish("It's a draw", 'draw', 'The board is full.');
        else api.say('Your turn.');
      }, 500);
    });
    render();
    return () => T.clear();
  }
};

// Dice helper: CSS dice with a ~700 ms tumble
// rollDice(box, count, T, done)
// box   = element that will hold the dice
// count = 1 or 2 dice
// T     = a timerBag (so closing the game cancels the animation)
// done  = called with an array of the final values AFTER the animation
// With reduced motion on, the dice just show the final faces.
const DIE_PIPS = { 0: [], 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
function dieHTML(v, rot = 0, dx = 0) {              // 3x3 grid of pips, numbered 1-9 left to right, top to bottom
  let pips = '';
  for (let i = 1; i <= 9; i++) pips += `<i class="pip${DIE_PIPS[v].includes(i) ? ' on' : ''}"></i>`;
  return `<span class="die" style="--rot:${rot}deg;--dx:${dx}px">${pips}</span>`;
}
const showDice = (box, values) => { box.innerHTML = values.map(v => dieHTML(v)).join(''); };
function rollDice(box, count, T, done) {
  const finals = Array.from({ length: count }, () => 1 + rand(6));
  if (reduceMotion()) { showDice(box, finals); done(finals); return; }
  const spin = T.every(() => {                      // new random faces + a little shake every 80 ms
    box.innerHTML = finals.map(() => dieHTML(1 + rand(6), rand(31) - 15, rand(9) - 4)).join('');
  }, 80);
  T.after(() => { clearInterval(spin); showDice(box, finals); done(finals); }, 700);
}

// Shut the Box
// Roll the dice, then pick open tiles that add up to the roll.
// Shut all 12 tiles to win. Best = lowest total left over.
GAMES.shut = {
  fmt: v => v + ' left',
  how: 'Roll the dice, then shut tiles that add up to your roll. Shut all twelve to win.',
  start(stage, api) {
    const T = timerBag(), open = Array(13).fill(true);      // open[1..12]
    let sel = new Set(), roll = 0, rolled = false, rolling = false, over = false;
    stage.innerHTML =
      '<div class="dice-wrap"><div class="dice" id="dice" aria-hidden="true"></div><p class="dice-total" id="dt" aria-hidden="true">Roll to begin</p></div>' +
      '<div class="tiles">' + Array.from({ length: 12 }, (_, i) => `<button class="tile" data-n="${i + 1}">${i + 1}</button>`).join('') + '</div>' +
      '<div class="center"><button class="btn" id="rl" type="button">Roll dice</button> <button class="btn btn-ghost" id="sh" type="button" disabled>Shut tiles</button></div>';
    const tiles = $$('.tile', stage), rl = $('#rl', stage), sh = $('#sh', stage), dice = $('#dice', stage);
    showDice(dice, [0, 0]);                                  // blank dice before the first roll
    api.say('Shut all twelve tiles to win.');

    const left = () => open.reduce((s, v, n) => s + (n && v ? n : 0), 0);
    const selSum = () => [...sel].reduce((s, n) => s + n, 0);
    const can = (t, s = 1) => {                              // can the open tiles make the total t?
      if (t === 0) return true;
      for (let n = s; n <= 12 && n <= t; n++) if (open[n] && can(t - n, n + 1)) return true;
      return false;
    };
    function render() {
      tiles.forEach((el, i) => {
        const n = i + 1;
        el.className = 'tile' + (!open[n] ? ' shut' : sel.has(n) ? ' sel' : '');
        el.disabled = !open[n];
        el.setAttribute('aria-pressed', String(sel.has(n)));
      });
      sh.textContent = rolled ? `Shut tiles (${selSum()} / ${roll})` : 'Shut tiles';
      sh.disabled = !rolled || selSum() !== roll;
      const canRoll = !rolled && !rolling && !over;           // Roll dice is primary only when it can be used
      rl.disabled = !canRoll;
      rl.textContent = rolling ? 'Rolling…' : 'Roll dice';
      rl.classList.toggle('is-running', rolling);
      rl.classList.toggle('btn-ghost', !canRoll && !rolling);
      sh.classList.toggle('btn-ghost', sh.disabled);          // Shut tiles is primary only when the picked tiles match the roll
      rl.setAttribute('aria-busy', String(rolling));
    }
    function end(prefix) {
      over = true; rolled = false; render();
      const score = left();
      if (score === 0) { api.say('You shut the box!'); api.win(); api.score('shut', 0, false); api.result('win', 'You shut all twelve tiles.'); }
      else {
        const isBest = api.score('shut', score, false);
        api.say(`${prefix} ${score} left over${isBest ? ' (new best!)' : ''}.`);
        api.result('loss', `${score} left over.${isBest ? ' New best!' : ''}`, 'Game over');
      }
    }
    rl.addEventListener('click', () => {
      if (rolled || rolling || over) return;
      rolling = true; $('#dt', stage).textContent = '…'; render();
      const oneDie = [7, 8, 9, 10, 11, 12].every(n => !open[n]);   // one die once tiles 7 to 12 are all shut
      rollDice(dice, oneDie ? 1 : 2, T, vals => {            // runs AFTER the tumble finishes
        rolling = false; roll = vals.reduce((a, b) => a + b, 0); rolled = true; sel.clear();
        $('#dt', stage).textContent = '= ' + roll;
        const said = vals.length === 1 ? `You rolled ${roll}.` : `You rolled ${vals[0]} and ${vals[1]}, total ${roll}.`;
        if (!can(roll)) return end(said + ' No move possible.');
        api.say(said + ` Pick open tiles that add up to ${roll}.`); render();
      });
    });
    stage.addEventListener('click', e => {
      const el = e.target.closest('.tile');
      if (!el || !rolled || rolling || over) return;
      const n = +el.dataset.n;
      sel.has(n) ? sel.delete(n) : sel.add(n);
      api.say(selSum() === roll ? `Selected ${selSum()} of ${roll}. Press Shut tiles.` : `Selected ${selSum()} of ${roll}. Pick open tiles that add up to ${roll}.`); render();
    });
    sh.addEventListener('click', () => {
      sel.forEach(n => { open[n] = false; });
      sel.clear(); rolled = false;
      if (left() === 0) return end('');
      api.say('Roll again.'); render();
    });
    render();
    return () => T.clear();
  }
};

// Reaction Time (5 rounds)
// Wait for the pad to turn green, then tap as fast as you can.
// Tapping too early restarts the round. Score = average in ms.
GAMES.react = {
  fmt: v => v + ' ms',
  how: 'Tap the pad to start a round, wait for green, then tap fast. Five rounds.',
  start(stage, api) {
    const T = timerBag(), ROUNDS = 5;
    stage.innerHTML =
      '<div class="game-info"><span>Round: <b id="rd">1</b>/5</span><span>Last: <b id="ls">–</b></span></div>' +
      '<button class="react" id="pad" type="button" data-s="idle">Tap to start</button>' +
      '<ol class="times" id="tl" aria-label="Your reaction times"></ol>';
    const pad = $('#pad', stage), times = [];
    let state = 'idle', t0 = 0;
    api.say('Wait for green, then tap!');

    const set = (s, text) => { state = s; pad.dataset.s = s; pad.textContent = text; };
    function begin() {
      set('wait', 'Wait for green…');
      T.after(() => { set('go', 'TAP NOW!'); t0 = performance.now(); }, 1200 + Math.random() * 2800);
    }
    function press() {
      if (state === 'idle' || state === 'soon' || state === 'result') return begin();
      if (state === 'wait') {                                   // too early: cancel the green flash
        T.clear(); set('soon', 'Too soon! Tap to try this round again');
        return;
      }
      if (state === 'go') {
        const ms = Math.round(performance.now() - t0);
        times.push(ms);
        $('#ls', stage).textContent = ms + ' ms';
        const li = document.createElement('li');
        li.textContent = `Round ${times.length}: ${ms} ms`;
        $('#tl', stage).appendChild(li);
        if (times.length === ROUNDS) {
          const avg = Math.round(times.reduce((a, b) => a + b, 0) / ROUNDS);
          set('done', `Average: ${avg} ms`);
          const isBest = api.score('react', avg, false);
          api.say(`${avg} ms average${isBest ? ' (new best!)' : ''}.`);
          if (avg <= 300) api.win();
          api.result(avg <= 300 ? 'win' : 'loss', `Average: ${avg} ms. Goal: 300 ms or less.${isBest ? ' New best!' : ''}`,
            avg <= 300 ? 'You win!' : 'Not this time');
        } else {
          $('#rd', stage).textContent = times.length + 1;
          set('result', `${ms} ms. Tap for the next round`);
        }
      }
    }
    onPress(pad, press);
    return () => T.clear();
  }
};

// Chess rules (pure functions, no DOM)
// Board = array of 64 strings like 'wP' or 'bK' ('' = empty). Index 0 = a8, 63 = h1.
// Included: all piece moves, check, checkmate, stalemate, pawn promotion to queen.
// Left out to keep it simple: castling and en passant.
const CH_DIRS = { N: [[1,2],[2,1],[-1,2],[-2,1],[1,-2],[2,-1],[-1,-2],[-2,-1]], B: [[1,1],[1,-1],[-1,1],[-1,-1]], R: [[1,0],[-1,0],[0,1],[0,-1]] };
CH_DIRS.Q = [...CH_DIRS.B, ...CH_DIRS.R]; CH_DIRS.K = CH_DIRS.Q;
const CH_VAL = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 1000 };

function chAttacks(bd, i) {                         // squares this piece attacks (pawns: diagonals only)
  const p = bd[i], t = p[1], r = i >> 3, c = i & 7, out = [];
  if (t === 'P') {
    const dr = p[0] === 'w' ? -1 : 1;
    [-1, 1].forEach(dc => { const R = r + dr, C = c + dc; if (R >= 0 && R < 8 && C >= 0 && C < 8) out.push(R * 8 + C); });
    return out;
  }
  const slide = 'BRQ'.includes(t);
  for (const [dr, dc] of CH_DIRS[t]) {
    let R = r + dr, C = c + dc;
    while (R >= 0 && R < 8 && C >= 0 && C < 8) {
      out.push(R * 8 + C);
      if (!slide || bd[R * 8 + C]) break;
      R += dr; C += dc;
    }
  }
  return out;
}
function chPseudo(bd, i) {                          // moves ignoring "would my king be in check?"
  const p = bd[i], s = p[0];
  if (p[1] !== 'P') return chAttacks(bd, i).filter(x => !bd[x] || bd[x][0] !== s);
  const dr = s === 'w' ? -1 : 1, f = i + dr * 8, out = [];
  if (bd[f] === '') { out.push(f); if ((i >> 3) === (s === 'w' ? 6 : 1) && bd[f + dr * 8] === '') out.push(f + dr * 8); }
  chAttacks(bd, i).forEach(x => { if (bd[x] && bd[x][0] !== s) out.push(x); });
  return out;
}
function chApply(bd, from, to) {
  const nb = bd.slice(); nb[to] = nb[from]; nb[from] = '';
  if (nb[to][1] === 'P' && (to >> 3 === 0 || to >> 3 === 7)) nb[to] = nb[to][0] + 'Q';   // promotion
  return nb;
}
function chInCheck(bd, s) {
  const k = bd.indexOf(s + 'K');
  if (k < 0) return true;
  return bd.some((p, i) => p && p[0] !== s && chAttacks(bd, i).includes(k));
}
const chLegalFrom = (bd, i) => chPseudo(bd, i).filter(t => !chInCheck(chApply(bd, i, t), bd[i][0]));
function chAllLegal(bd, s) {
  const out = [];
  bd.forEach((p, i) => { if (p && p[0] === s) chLegalFrom(bd, i).forEach(t => out.push([i, t])); });
  return out;
}
const chMaterial = bd => bd.reduce((sum, p) => sum + (p ? (p[0] === 'b' ? 1 : -1) * CH_VAL[p[1]] : 0), 0);
function chPick(bd) {                               // computer (black): looks 2 plies ahead on material
  let best = -1e9, pick = null;
  for (const [f, t] of chAllLegal(bd, 'b')) {
    const nb = chApply(bd, f, t); let worst = 1e9, any = false;
    nb.forEach((p, i) => {
      if (p && p[0] === 'w') chPseudo(nb, i).forEach(t2 => { any = true; worst = Math.min(worst, chMaterial(chApply(nb, i, t2))); });
    });
    const s = (any ? worst : chMaterial(nb)) + Math.random() * 0.4;
    if (s > best) { best = s; pick = [f, t]; }
  }
  return pick;
}

// Chess. You are white (bottom), the computer is black
// Tap a piece, then tap a highlighted square.
GAMES.chess = {
  wins: true,
  how: 'You play white. Tap a piece, then a highlighted square, and checkmate the black king.',
  start(stage, api) {
    const T = timerBag();
    const GLYPH = { K: '♚', Q: '♛', R: '♜', B: '♝', N: '♞', P: '♟' };
    const NAME = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight', P: 'pawn' };
    let b = Array(64).fill('');
    'RNBQKBNR'.split('').forEach((p, c) => { b[c] = 'b' + p; b[8 + c] = 'bP'; b[48 + c] = 'wP'; b[56 + c] = 'w' + p; });
    let sel = -1, targets = [], over = false, busy = false, last = [];   // last = [from, to] of the latest move

    stage.innerHTML = '<div class="cboard">' + b.map((_, i) => `<button class="sq" data-i="${i}"></button>`).join('') + '</div>';
    const sq = $$('.sq', stage);
    api.say('Your move (white). Tap a piece.');

    function render() {
      const checked = ['w', 'b'].filter(s => chInCheck(b, s)).map(s => b.indexOf(s + 'K'));   // kings in check
      sq.forEach((el, i) => {
        const p = b[i];
        el.className = 'sq ' + (((i >> 3) + (i & 7)) % 2 ? 'd' : 'l') + (i === sel ? ' sel' : '') + (targets.includes(i) ? ' tgt' : '') +
          (last.includes(i) ? ' last' : '') + (checked.includes(i) ? ' check' : '');
        el.innerHTML = p ? `<span class="pc ${p[0]}">${GLYPH[p[1]]}\uFE0E</span>` : '';
        el.setAttribute('aria-label', 'abcdefgh'[i & 7] + (8 - (i >> 3)) + ', ' + (p ? (p[0] === 'w' ? 'white ' : 'black ') + NAME[p[1]] : 'empty') +
          (last.includes(i) ? ', last move' : '') + (checked.includes(i) ? ', in check' : ''));
      });
    }
    function finish(text, kind, detail) {
      over = true; busy = false; render(); api.say(text);
      if (kind === 'win') {
        api.win();
        const wins = (parseFloat(store.get('bb-best-chess')) || 0) + 1;
        api.score('chess', wins);
        detail += ` ${wins} ${wins === 1 ? 'win' : 'wins'} in total.`;
      }
      api.result(kind, detail);
    }
    function computer() {
      const m = chPick(b);
      b = chApply(b, m[0], m[1]); last = m; busy = false; render();
      if (!chAllLegal(b, 'w').length) {
        return chInCheck(b, 'w') ? finish('Checkmate. Computer wins', 'loss', 'Checkmate. The computer trapped your king.')
                                 : finish('Stalemate. It is a draw', 'draw', 'Stalemate: you have no legal move.');
      }
      api.say(chInCheck(b, 'w') ? 'Check! Your move.' : 'Your move.');
    }
    stage.addEventListener('click', e => {
      const el = e.target.closest('.sq');
      if (!el || over || busy) return;
      const i = +el.dataset.i;
      if (sel >= 0 && targets.includes(i)) {                  // make the move
        b = chApply(b, sel, i); last = [sel, i]; sel = -1; targets = []; render();
        if (!chAllLegal(b, 'b').length) {
          return chInCheck(b, 'b') ? finish('Checkmate! You win', 'win', 'Checkmate. You trapped the black king.')
                                   : finish('Stalemate. It is a draw', 'draw', 'Stalemate: black has no legal move.');
        }
        busy = true; api.say('Computer is thinking…');
        T.after(computer, 450);
        return;
      }
      if (b[i] && b[i][0] === 'w') { sel = i; targets = chLegalFrom(b, i); } else { sel = -1; targets = []; }
      render();
    });
    render();
    return () => T.clear();
  }
};

// Show saved bests on the cards (after every game is defined, so each one uses its own label)
showBests();