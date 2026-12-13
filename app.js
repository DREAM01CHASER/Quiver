/* QUIVER — app.js
 * Stage 1: render today's EASY board as an inline SVG.
 * (Interaction arrives in the next stage; this already uses the real generator.)
 */
(function () {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var CELL = 64; // SVG units per grid cell
  var PAD = 30;  // room around the grid for arrowheads
  var COLOURS = [
    '#ffb454', '#4fd1c5', '#f6c95c', '#a78bfa', '#6ee7b7',
    '#fb7185', '#93c5fd', '#f472b6', '#facc15', '#38bdf8'
  ];
  var ICE_COLOUR = '#8fd8ff';

  var boardEl = document.getElementById('board');
  var shapeChip = document.getElementById('shape-chip');
  var puzzleChip = document.getElementById('puzzle-chip');
  var metaEl = document.getElementById('meta');

  /* ---------------------------- svg helpers --------------------------- */

  function svgNode(name, attrs) {
    var node = document.createElementNS(SVG_NS, name);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        node.setAttribute(key, attrs[key]);
      });
    }
    return node;
  }

  function dirVector(dir) {
    if (dir === 'U') return [-1, 0];
    if (dir === 'D') return [1, 0];
    if (dir === 'L') return [0, -1];
    return [0, 1];
  }

  // Draw one arrow: a thick bar plus a triangular head, pointing along `dir`.
  function drawArrow(arrow) {
    var colour = arrow.ice ? ICE_COLOUR : COLOURS[arrow.id % COLOURS.length];
    var d = dirVector(arrow.dir);
    var dr = d[0];
    var dc = d[1];

    // Cell centres of the tail and the head.
    var tailX = PAD + arrow.c * CELL + CELL / 2;
    var tailY = PAD + arrow.r * CELL + CELL / 2;
    var headX = tailX + dc * (arrow.len - 1) * CELL;
    var headY = tailY + dr * (arrow.len - 1) * CELL;

    // Arrowhead: tip slightly beyond the head centre, base just behind it.
    var tipX = headX + dc * CELL * 0.31;
    var tipY = headY + dr * CELL * 0.31;
    var baseX = headX - dc * CELL * 0.14;
    var baseY = headY - dr * CELL * 0.14;
    var perpX = -dr;
    var perpY = dc;
    var half = CELL * 0.33;

    // 1-cell arrows get a short shaft so they still read as an arrow.
    var startX = arrow.len > 1 ? tailX : tailX - dc * CELL * 0.34;
    var startY = arrow.len > 1 ? tailY : tailY - dr * CELL * 0.34;

    var group = svgNode('g', { class: 'arrow' });

    group.appendChild(svgNode('line', {
      x1: startX,
      y1: startY,
      x2: baseX,
      y2: baseY,
      stroke: colour,
      'stroke-width': CELL * 0.30,
      'stroke-linecap': 'round'
    }));

    group.appendChild(svgNode('polygon', {
      points: [
        tipX + ',' + tipY,
        (baseX + perpX * half) + ',' + (baseY + perpY * half),
        (baseX - perpX * half) + ',' + (baseY - perpY * half)
      ].join(' '),
      fill: colour
    }));

    if (arrow.ice) {
      // A little snowflake sits on the bar, pushed behind the head for 1-cell ice.
      var midX = (tailX + headX) / 2 - dc * (arrow.len === 1 ? CELL * 0.26 : 0);
      var midY = (tailY + headY) / 2 - dr * (arrow.len === 1 ? CELL * 0.26 : 0);
      var mark = svgNode('text', { x: midX, y: midY, class: 'ice-mark' });
      mark.textContent = '❄';
      group.appendChild(mark);
    }

    return group;
  }

  function buildBoardSvg(puzzle) {
    var width = puzzle.cols * CELL + PAD * 2;
    var height = puzzle.rows * CELL + PAD * 2;

    var svg = svgNode('svg', {
      viewBox: '0 0 ' + width + ' ' + height,
      class: 'board-svg',
      role: 'img',
      'aria-label': 'Easy board in the shape of ' + puzzle.shapeName +
        ' with ' + puzzle.arrows.length + ' arrows.'
    });

    var title = svgNode('title');
    title.textContent = puzzle.shapeName + ' — ' + puzzle.arrows.length + ' arrows';
    svg.appendChild(title);

    // Shape cells.
    for (var r = 0; r < puzzle.rows; r++) {
      for (var c = 0; c < puzzle.cols; c++) {
        if (!puzzle.mask[r][c]) continue;
        svg.appendChild(svgNode('rect', {
          x: PAD + c * CELL + 3,
          y: PAD + r * CELL + 3,
          width: CELL - 6,
          height: CELL - 6,
          rx: 11,
          class: 'tile'
        }));
      }
    }

    // Ice first, so solid arrows paint on top.
    puzzle.arrows.forEach(function (arrow) {
      if (arrow.ice) svg.appendChild(drawArrow(arrow));
    });
    puzzle.arrows.forEach(function (arrow) {
      if (!arrow.ice) svg.appendChild(drawArrow(arrow));
    });

    return svg;
  }

  /* ------------------------------- page ------------------------------- */

  function showError(message) {
    boardEl.textContent = '';
    var p = document.createElement('p');
    p.className = 'board-error';
    p.textContent = message;
    boardEl.appendChild(p);
    metaEl.textContent = '';
  }

  function render() {
    var gen = window.QuiverGen;
    if (!gen) {
      showError('The puzzle engine did not load. Reload the page.');
      return;
    }

    var today = new Date();
    var dateKey = gen.dateKeyFromDate(today);

    var puzzle;
    try {
      puzzle = gen.generatePuzzle(dateKey, 'easy');
    } catch (err) {
      showError('Today\u2019s board is not ready yet. Check your device date.');
      return;
    }

    boardEl.textContent = '';
    boardEl.appendChild(buildBoardSvg(puzzle));

    shapeChip.textContent = 'Today\u2019s shape: ' + puzzle.shapeName;
    puzzleChip.textContent = 'Puzzle #' + puzzle.number;

    var free = gen.freeArrows(puzzle).length;
    metaEl.textContent = 'Easy \u00b7 ' + puzzle.arrows.length + ' arrows \u00b7 ' +
      puzzle.parTaps + ' taps to clear \u00b7 ' + free + ' ready now';

    document.title = 'QUIVER #' + puzzle.number + ' — Easy';
  }

  render();
})();
