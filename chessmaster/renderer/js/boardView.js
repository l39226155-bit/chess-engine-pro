const GLYPHS = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

function parseFenBoard(fen) {
  const placement = String(fen || '').split(' ')[0] || '8/8/8/8/8/8/8/8';
  const ranks = placement.split('/');
  const board = {};
  for (let rankIndex = 0; rankIndex < 8; rankIndex++) {
    const rank = 7 - rankIndex;
    const rankText = ranks[rankIndex] || '8';
    let file = 0;
    for (const char of rankText) {
      if (/\d/.test(char)) {
        file += Number.parseInt(char, 10);
      } else {
        if (file < 8) {
          const square = `${FILES[file]}${rank + 1}`;
          board[square] = {
            color: char === char.toUpperCase() ? 'w' : 'b',
            type: char.toLowerCase()
          };
        }
        file += 1;
      }
    }
  }
  return board;
}

export function findKingSquare(fen, color) {
  const board = parseFenBoard(fen);
  for (const [square, piece] of Object.entries(board)) {
    if (piece.type === 'k' && piece.color === color) return square;
  }
  return null;
}

function squareXY(square, orientation) {
  const file = square.charCodeAt(0) - 97;
  const rank = Number.parseInt(square[1], 10) - 1;
  const x = orientation === 'black' ? (7 - file) * 100 : file * 100;
  const y = orientation === 'black' ? rank * 100 : (7 - rank) * 100;
  return { x, y };
}

function arrowSvg(arrow, orientation) {
  if (!arrow || !arrow.from || !arrow.to) return '';
  const from = squareXY(arrow.from, orientation);
  const to = squareXY(arrow.to, orientation);
  const x1 = from.x + 50;
  const y1 = from.y + 50;
  const x2 = to.x + 50;
  const y2 = to.y + 50;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length = Math.hypot(dx, dy);
  if (length < 1) return '';
  const ux = dx / length;
  const uy = dy / length;
  const headLength = 30;
  const headWidth = 18;
  const color = arrow.color || '#8B5CF6';
  const width = arrow.width || 10;
  const opacity = arrow.opacity ?? 0.92;
  const startX = x1 + ux * 20;
  const startY = y1 + uy * 20;
  const endX = x2 - ux * (headLength * 0.65);
  const endY = y2 - uy * (headLength * 0.65);
  const px = -uy;
  const py = ux;
  const baseX = endX - ux * headLength;
  const baseY = endY - uy * headLength;
  const p1 = `${endX},${endY}`;
  const p2 = `${baseX + px * headWidth},${baseY + py * headWidth}`;
  const p3 = `${baseX - px * headWidth},${baseY - py * headWidth}`;
  return `<g opacity="${opacity}">
    <line x1="${startX}" y1="${startY}" x2="${endX}" y2="${endY}" stroke="${color}" stroke-width="${width}" stroke-linecap="round" />
    <polygon points="${p1} ${p2} ${p3}" fill="${color}" />
  </g>`;
}

export class ChessBoardView {
  constructor(container, { onSquareClick } = {}) {
    this.container = container;
    this.onSquareClick = onSquareClick || (() => {});
    this.state = {
      fen: '8/8/8/8/8/8/8/8 w - - 0 1',
      orientation: 'white',
      interactive: false,
      selected: null,
      targets: [],
      lastMove: null,
      checkSquare: null,
      arrows: []
    };
    this.container.classList.add('chess-board');
    this.container.addEventListener('click', (event) => {
      const square = event.target && event.target.closest ? event.target.closest('[data-square]') : null;
      if (!square || !this.state.interactive) return;
      this.onSquareClick(square.getAttribute('data-square'));
    });
  }

  setState(patch) {
    this.state = { ...this.state, ...patch };
    this.render();
  }

  render() {
    const { fen, orientation, interactive, selected, targets, lastMove, checkSquare, arrows } = this.state;
    const board = parseFenBoard(fen);
    const targetSet = new Set(targets || []);
    const svgParts = [
      `<svg class="board-svg ${interactive ? 'interactive' : ''}" viewBox="0 0 800 800" role="img" aria-label="Schachbrett">`
    ];

    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const screenFile = orientation === 'black' ? 7 - col : col;
        const screenRank = orientation === 'black' ? row : 7 - row;
        const square = `${FILES[screenFile]}${screenRank + 1}`;
        const isLight = (screenFile + screenRank) % 2 === 1;
        let fill = isLight ? '#B9B7CE' : '#55516D';
        const x = col * 100;
        const y = row * 100;

        if (lastMove && (lastMove.from === square || lastMove.to === square)) {
          fill = isLight ? '#9D92D9' : '#6E5CA8';
        }
        if (square === selected) {
          fill = '#8B5CF6';
        }
        if (square === checkSquare) {
          fill = isLight ? '#E98A8A' : '#B94B4B';
        }
        svgParts.push(`<rect data-square="${square}" x="${x}" y="${y}" width="100" height="100" fill="${fill}" />`);

        if (targetSet.has(square)) {
          const capture = Boolean(board[square]);
          if (capture) {
            svgParts.push(`<circle cx="${x + 50}" cy="${y + 50}" r="42" fill="none" stroke="rgba(139,92,246,0.9)" stroke-width="8" pointer-events="none" />`);
          } else {
            svgParts.push(`<circle cx="${x + 50}" cy="${y + 50}" r="14" fill="rgba(139,92,246,0.85)" pointer-events="none" />`);
          }
        }
      }
    }

    // Coordinates
    for (let i = 0; i < 8; i++) {
      const fileLabel = orientation === 'black' ? FILES[7 - i] : FILES[i];
      const rankLabel = orientation === 'black' ? i + 1 : 8 - i;
      svgParts.push(`<text x="${i * 100 + 94}" y="794" text-anchor="end" class="coord">${fileLabel}</text>`);
      svgParts.push(`<text x="6" y="${i * 100 + 18}" text-anchor="start" class="coord">${rankLabel}</text>`);
    }

    // Arrows under pieces
    if (Array.isArray(arrows)) {
      for (const arrow of arrows) {
        svgParts.push(arrowSvg(arrow, orientation));
      }
    }

    // Pieces
    for (const [square, piece] of Object.entries(board)) {
      const { x, y } = squareXY(square, orientation);
      const glyph = GLYPHS[piece.type] || '';
      const isWhite = piece.color === 'w';
      const fill = isWhite ? '#F8FAFC' : '#0E1015';
      const stroke = isWhite ? '#0B0D10' : '#D8DCE8';
      svgParts.push(
        `<text x="${x + 50}" y="${y + 56}" text-anchor="middle" font-size="72" class="piece ${isWhite ? 'white' : 'black'}" fill="${fill}" stroke="${stroke}" stroke-width="1.6" paint-order="stroke" pointer-events="none">${glyph}</text>`
      );
    }

    svgParts.push('</svg>');
    this.container.innerHTML = svgParts.join('');
  }
}
