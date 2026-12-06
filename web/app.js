// Frontend do xadrez: tabuleiro, regras (mysystem.js) e chamada à engine.
//
// Contrato com o backend:
//   POST api/move
//   pedido:   { "fen": "<posição atual>", "moves": ["e2e4", "e7e5"], "level": 2 }
//   resposta: { "move": "g1f3" }                         lance em notação UCI
//             { "move": null, "result": "checkmate" }    sem lances legais
//
// Se o servidor não tiver /api/move (404, 405 ou 501) ou não responder,
// o frontend usa uma engine local que joga lances aleatórios.

import { Chess } from "./vendor/chess.js";

const FILES = "abcdefgh";
const PIECE_NAMES = { p: "peão", n: "cavalo", b: "bispo", r: "torre", q: "dama", k: "rei" };
const COLOR_NAMES = { w: "branco", b: "preto" };
const ENGINE_TIMEOUT_MS = 60_000;
const LOCAL_ENGINE_DELAY_MS = 350;

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

// ---------- estado ----------

const state = {
  game: new Chess(),
  player: "w",          // cor do jogador nesta partida
  nextColor: "w",       // cor escolhida para a próxima partida
  level: 2,
  selected: null,       // casa selecionada, ex.: "e2"
  lastMove: null,       // { from, to }
  thinking: false,
  over: null,           // texto de fim de partida
  error: null,          // texto de erro da engine
  engineSource: null,   // "server" ou "local"
  gameId: 0,            // para ignorar respostas de partidas anteriores
  drag: null,
};

// ---------- elementos ----------

const boardEl = document.getElementById("board");
const statusEl = document.getElementById("status");
const noteEl = document.getElementById("status-note");
const movesEl = document.getElementById("moves");
const promotionEl = document.getElementById("promotion");
const promotionChoicesEl = document.getElementById("promotion-choices");
const newGameBtn = document.getElementById("new-game");
const resignBtn = document.getElementById("resign");

// ---------- preferências (só neste browser) ----------

function loadPrefs() {
  try {
    const level = Number(localStorage.getItem("mysystem.level"));
    if (level >= 1 && level <= 4) state.level = level;
    const color = localStorage.getItem("mysystem.color");
    if (color === "w" || color === "b") state.nextColor = color;
  } catch { /* sem armazenamento: usa os valores por omissão */ }
  document.querySelector(`input[name=level][value="${state.level}"]`).checked = true;
  document.querySelector(`input[name=color][value="${state.nextColor}"]`).checked = true;
}

function savePref(key, value) {
  try { localStorage.setItem(key, String(value)); } catch { /* ignora */ }
}

// ---------- ajudas ----------

function uciHistory() {
  return state.game.history({ verbose: true }).map((m) => m.from + m.to + (m.promotion ?? ""));
}

function isPlayerTurn() {
  return !state.over && !state.error && !state.thinking && state.game.turn() === state.player;
}

function squareAt(row, col) {
  const white = state.player === "w";
  const file = FILES[white ? col : 7 - col];
  const rank = white ? 8 - row : row + 1;
  return file + rank;
}

function squareEl(square) {
  return boardEl.querySelector(`[data-square="${square}"]`);
}

function legalTargets(from) {
  return state.game.moves({ square: from, verbose: true });
}

function pieceSrc(piece) {
  return `pieces/${piece.color}${piece.type.toUpperCase()}.svg`;
}

function kingSquare(color) {
  for (const row of state.game.board()) {
    for (const cell of row) {
      if (cell && cell.type === "k" && cell.color === color) return cell.square;
    }
  }
  return null;
}

// ---------- desenho ----------

function render() {
  const hadFocus = boardEl.contains(document.activeElement);
  const focused = hadFocus ? document.activeElement.dataset.square : null;
  const targets = state.selected ? legalTargets(state.selected) : [];
  const targetMap = new Map(targets.map((m) => [m.to, m]));
  const checkSq = state.game.inCheck() ? kingSquare(state.game.turn()) : null;
  const canMove = isPlayerTurn();

  const frag = document.createDocumentFragment();
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const square = squareAt(row, col);
      const fileIdx = FILES.indexOf(square[0]);
      const rank = Number(square[1]);
      const dark = (fileIdx + rank) % 2 === 1; // a1 é escura, h1 é clara
      const piece = state.game.get(square);

      const el = document.createElement("button");
      el.type = "button";
      el.className = "sq" + (dark ? " dark" : "");
      el.dataset.square = square;
      el.tabIndex = square === (focused ?? squareAt(7, 0)) ? 0 : -1;
      el.setAttribute("role", "gridcell");
      el.setAttribute("aria-label", piece
        ? `${square}, ${PIECE_NAMES[piece.type]} ${COLOR_NAMES[piece.color]}`
        : square);

      if (state.lastMove && (square === state.lastMove.from || square === state.lastMove.to)) el.classList.add("last");
      if (square === state.selected) el.classList.add("selected");
      if (square === checkSq) el.classList.add("check");
      if (targetMap.has(square)) {
        el.classList.add("target");
        if (piece || targetMap.get(square).flags.includes("e")) el.classList.add("capture");
      }
      if (canMove && piece && piece.color === state.player) el.classList.add("movable");

      if (col === 0) el.insertAdjacentHTML("beforeend", `<span class="coord rank">${rank}</span>`);
      if (row === 7) el.insertAdjacentHTML("beforeend", `<span class="coord file">${square[0]}</span>`);

      if (piece) {
        const img = document.createElement("img");
        img.className = "piece";
        img.src = pieceSrc(piece);
        img.alt = "";
        img.draggable = false;
        el.appendChild(img);
      }
      frag.appendChild(el);
    }
  }
  boardEl.replaceChildren(frag);
  // devolve o foco à mesma casa depois de redesenhar
  if (focused) squareEl(focused)?.focus({ preventScroll: true });

  renderStatus();
  renderMoves();
  resignBtn.disabled = Boolean(state.over) || state.game.history().length === 0;
}

function renderStatus() {
  const g = state.game;
  statusEl.classList.toggle("thinking", state.thinking);
  noteEl.replaceChildren();

  if (state.error) {
    statusEl.textContent = "A engine falhou";
    noteEl.textContent = state.error + " ";
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "btn";
    retry.style.marginTop = "8px";
    retry.textContent = "Pedir o lance de novo";
    retry.addEventListener("click", () => {
      state.error = null;
      askEngine();
    });
    noteEl.append(document.createElement("br"), retry);
    return;
  }

  if (state.over) {
    statusEl.textContent = state.over;
  } else if (state.thinking) {
    statusEl.textContent = "A engine está a pensar";
  } else if (g.turn() === state.player) {
    statusEl.textContent = g.inCheck() ? "Xeque. A tua vez" : "A tua vez";
  } else {
    statusEl.textContent = "Vez da engine";
  }

  const notes = [];
  if (state.engineSource === "local") notes.push("Sem /api/move no servidor: a engine joga lances aleatórios.");
  if (state.nextColor !== state.player && !state.over && g.history().length > 0) {
    notes.push(`Jogas com as ${state.nextColor === "w" ? "brancas" : "pretas"} na próxima partida.`);
  }
  noteEl.textContent = notes.join(" ");
}

function renderMoves() {
  const history = state.game.history();
  movesEl.replaceChildren();
  if (history.length === 0) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = state.player === "w" ? "Faz o primeiro lance." : "A engine abre a partida.";
    movesEl.appendChild(li);
    return;
  }
  for (let i = 0; i < history.length; i += 2) {
    const li = document.createElement("li");
    const num = document.createElement("span");
    num.className = "num";
    num.textContent = `${i / 2 + 1}.`;
    li.appendChild(num);
    for (const idx of [i, i + 1]) {
      const span = document.createElement("span");
      span.className = "ply" + (idx === history.length - 1 ? " latest" : "");
      span.textContent = history[idx] ?? "";
      li.appendChild(span);
    }
    movesEl.appendChild(li);
  }
  movesEl.scrollTop = movesEl.scrollHeight;
}

// anima a peça da casa de origem para a de destino
function animateMove(from, to) {
  if (reducedMotion.matches) return;
  const fromEl = squareEl(from);
  const toEl = squareEl(to);
  const img = toEl?.querySelector(".piece");
  if (!fromEl || !img) return;
  const a = fromEl.getBoundingClientRect();
  const b = toEl.getBoundingClientRect();
  img.style.transition = "none";
  img.style.transform = `translate(${a.left - b.left}px, ${a.top - b.top}px)`;
  img.getBoundingClientRect(); // força o reflow
  img.style.transition = "transform 180ms cubic-bezier(.3,.7,.4,1)";
  img.style.transform = "";
  img.style.zIndex = "3";
  img.addEventListener("transitionend", () => { img.style.zIndex = ""; }, { once: true });
}

// ---------- jogadas ----------

function checkGameOver() {
  const g = state.game;
  if (g.isCheckmate()) {
    state.over = g.turn() === state.player ? "Xeque-mate. A engine ganhou" : "Xeque-mate. Ganhaste";
  } else if (g.isStalemate()) {
    state.over = "Empate por afogamento";
  } else if (g.isThreefoldRepetition()) {
    state.over = "Empate por repetição";
  } else if (g.isInsufficientMaterial()) {
    state.over = "Empate por falta de material";
  } else if (g.isDrawByFiftyMoves()) {
    state.over = "Empate pela regra dos 50 lances";
  }
  return Boolean(state.over);
}

function applyMove(move, { animate }) {
  let result;
  try {
    result = state.game.move(move);
  } catch {
    return null;
  }
  state.selected = null;
  state.lastMove = { from: result.from, to: result.to };
  checkGameOver();
  render();
  if (animate) animateMove(result.from, result.to);
  return result;
}

function playerMove(from, to, { animate }) {
  const target = legalTargets(from).find((m) => m.to === to);
  if (!target) return false;

  if (target.flags.includes("p")) {
    askPromotion(state.player).then((promotion) => {
      if (!promotion) { render(); return; }
      if (applyMove({ from, to, promotion }, { animate }) && !state.over) askEngine();
    });
    return true;
  }
  if (applyMove({ from, to }, { animate }) && !state.over) askEngine();
  return true;
}

function askPromotion(color) {
  return new Promise((resolve) => {
    promotionChoicesEl.replaceChildren();
    for (const type of ["q", "r", "b", "n"]) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.setAttribute("aria-label", PIECE_NAMES[type]);
      btn.innerHTML = `<img src="${pieceSrc({ color, type })}" alt="">`;
      btn.addEventListener("click", () => close(type));
      promotionChoicesEl.appendChild(btn);
    }
    const onKey = (e) => { if (e.key === "Escape") close(null); };
    const onBackdrop = (e) => { if (e.target === promotionEl) close(null); };
    function close(value) {
      promotionEl.hidden = true;
      document.removeEventListener("keydown", onKey);
      promotionEl.removeEventListener("click", onBackdrop);
      resolve(value);
    }
    document.addEventListener("keydown", onKey);
    promotionEl.addEventListener("click", onBackdrop);
    promotionEl.hidden = false;
    promotionChoicesEl.firstElementChild.focus();
  });
}

// ---------- engine ----------

function localEngine() {
  const moves = state.game.moves({ verbose: true });
  if (moves.length === 0) {
    return { move: null, result: state.game.inCheck() ? "checkmate" : "stalemate" };
  }
  const m = moves[Math.floor(Math.random() * moves.length)];
  return { move: m.from + m.to + (m.promotion ?? "") };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchEngine(payload) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ENGINE_TIMEOUT_MS);
  try {
    const res = await fetch("api/move", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
    if ([404, 405, 501].includes(res.status)) return null; // ainda não há engine no servidor
    if (!res.ok) {
      const text = (await res.text()).trim().slice(0, 200);
      throw new Error(`O servidor respondeu ${res.status}${text ? `: ${text}` : ""}.`);
    }
    try {
      return await res.json();
    } catch {
      throw new Error("A resposta de /api/move não é JSON válido.");
    }
  } catch (err) {
    if (err.name === "AbortError") throw new Error(`A engine não respondeu em ${ENGINE_TIMEOUT_MS / 1000} segundos.`);
    if (err instanceof TypeError) return null; // sem servidor (ex.: ficheiros abertos sem backend)
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function askEngine() {
  const id = state.gameId;
  state.thinking = true;
  render();

  const payload = { fen: state.game.fen(), moves: uciHistory(), level: state.level };
  let data;
  try {
    const started = performance.now();
    data = await fetchEngine(payload);
    if (data === null) {
      data = localEngine();
      state.engineSource = "local";
      await sleep(Math.max(0, LOCAL_ENGINE_DELAY_MS - (performance.now() - started)));
    } else {
      state.engineSource = "server";
    }
  } catch (err) {
    if (id !== state.gameId) return;
    state.thinking = false;
    state.error = err.message;
    render();
    return;
  }

  if (id !== state.gameId) return; // começou outra partida entretanto
  state.thinking = false;

  if (!data || data.move == null) {
    if (!checkGameOver()) {
      state.error = data?.result
        ? `A engine diz "${data.result}", mas ainda há lances legais.`
        : "A resposta de /api/move não traz nenhum lance.";
    }
    render();
    return;
  }

  const uci = String(data.move);
  const move = { from: uci.slice(0, 2), to: uci.slice(2, 4) };
  if (uci.length > 4) move.promotion = uci[4];
  if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci) || !applyMove(move, { animate: true })) {
    state.error = `A engine devolveu um lance ilegal: ${uci}.`;
    render();
  }
}

// ---------- partida ----------

function newGame() {
  state.gameId++;
  state.game = new Chess();
  state.player = state.nextColor;
  state.selected = null;
  state.lastMove = null;
  state.thinking = false;
  state.over = null;
  state.error = null;
  promotionEl.hidden = true;
  render();
  if (state.player === "b") askEngine();
}

function resign() {
  if (state.over || state.game.history().length === 0) return;
  state.gameId++; // ignora a resposta da engine, se estiver a pensar
  state.thinking = false;
  state.selected = null;
  state.error = null;
  state.over = "Desististe. A engine ganhou";
  render();
}

// ---------- interação com o tabuleiro ----------

function handleSquare(square, { animate }) {
  if (!isPlayerTurn()) return;
  const piece = state.game.get(square);

  if (state.selected && state.selected !== square) {
    if (playerMove(state.selected, square, { animate })) return;
  }
  if (piece && piece.color === state.player) {
    state.selected = state.selected === square ? null : square;
  } else {
    state.selected = null;
  }
  render();
}

function squareFromPoint(x, y) {
  const el = document.elementFromPoint(x, y)?.closest?.(".sq");
  return el && boardEl.contains(el) ? el.dataset.square : null;
}

boardEl.addEventListener("pointerdown", (e) => {
  if (e.button !== 0) return;
  const sqEl = e.target.closest(".sq");
  if (!sqEl) return;
  const square = sqEl.dataset.square;
  const piece = state.game.get(square);

  // clique num destino com uma peça já selecionada
  if (state.selected && state.selected !== square && legalTargets(state.selected).some((m) => m.to === square)) {
    e.preventDefault();
    handleSquare(square, { animate: true });
    return;
  }
  if (!isPlayerTurn() || !piece || piece.color !== state.player) {
    if (state.selected) { state.selected = null; render(); }
    return;
  }

  e.preventDefault();
  const wasSelected = state.selected === square;
  state.selected = square;
  render();

  const img = squareEl(square).querySelector(".piece");
  const rect = squareEl(square).getBoundingClientRect();
  state.drag = { from: square, wasSelected, startX: e.clientX, startY: e.clientY, img, size: rect.width, moving: null };
  boardEl.setPointerCapture(e.pointerId);
});

boardEl.addEventListener("pointermove", (e) => {
  const d = state.drag;
  if (!d) return;
  if (!d.moving) {
    if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 5) return;
    const clone = d.img.cloneNode();
    clone.classList.add("dragging");
    clone.style.width = clone.style.height = `${d.size}px`;
    document.body.appendChild(clone);
    d.img.classList.add("ghost");
    d.moving = clone;
  }
  d.moving.style.left = `${e.clientX - d.size / 2}px`;
  d.moving.style.top = `${e.clientY - d.size / 2}px`;
});

function endDrag(e) {
  const d = state.drag;
  if (!d) return;
  state.drag = null;
  if (d.moving) {
    d.moving.remove();
    d.img.classList.remove("ghost");
    const to = e.type === "pointerup" ? squareFromPoint(e.clientX, e.clientY) : null;
    if (to && to !== d.from && playerMove(d.from, to, { animate: false })) return;
    render();
  } else if (d.wasSelected) {
    // segundo clique na mesma peça: tira a seleção
    state.selected = null;
    render();
  }
}

boardEl.addEventListener("pointerup", endDrag);
boardEl.addEventListener("pointercancel", endDrag);

// teclado: setas para andar pelas casas, Enter ou espaço para escolher
boardEl.addEventListener("keydown", (e) => {
  const sqEl = e.target.closest(".sq");
  if (!sqEl) return;
  const square = sqEl.dataset.square;

  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    handleSquare(square, { animate: true });
    squareEl(square)?.focus();
    return;
  }

  const dirs = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
  if (!dirs[e.key]) return;
  e.preventDefault();
  const idx = [...boardEl.children].indexOf(sqEl);
  const row = Math.min(7, Math.max(0, Math.floor(idx / 8) + dirs[e.key][0]));
  const col = Math.min(7, Math.max(0, (idx % 8) + dirs[e.key][1]));
  const next = boardEl.children[row * 8 + col];
  sqEl.tabIndex = -1;
  next.tabIndex = 0;
  next.focus();
});

// ---------- controlos ----------

newGameBtn.addEventListener("click", newGame);
resignBtn.addEventListener("click", resign);

document.getElementById("level").addEventListener("change", (e) => {
  state.level = Number(e.target.value);
  savePref("mysystem.level", state.level);
});

document.getElementById("color").addEventListener("change", (e) => {
  state.nextColor = e.target.value;
  savePref("mysystem.color", state.nextColor);
  // antes do primeiro lance (ou no fim da partida) a troca é imediata
  if (state.over || state.game.history().length === 0) newGame();
  else render();
});

loadPrefs();
newGame();
