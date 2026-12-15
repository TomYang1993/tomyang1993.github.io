// Print a shared letter grid, with a fluid left side and a fixed right side.
function drawLetterpress(canvas, motion) {
  const ctx = canvas.getContext('2d');
  const stock = document.createElement('canvas');
  const texts = [
    'SENSIBILITY IMAGERY RHYTHM FORM COLOUR TEXTURE DESIGN FEELING ',
    'RATIONALITY ALGORITHM CODE LOGIC SYSTEMS FUNCTION DATA STRUCTURE '
  ];
  const lit = [0,0];
  const pointer = {x:0,y:0,visible:false};
  function track(event) {
    if (event.pointerType === 'touch' || motion.matches) return;
    const bounds = canvas.getBoundingClientRect();
    pointer.x = event.clientX-bounds.left;
    pointer.y = event.clientY-bounds.top;
    pointer.visible = true;
  }
  function resetPointer() {
    pointer.visible = false;
  }
  let frame, resizeFrame, last, width, height, typeSize, grids;

  // A small repeating paper sample keeps the grain still across animation frames.
  function paper() {
    let seed = 813;
    const random = () => (seed = seed*16807%2147483647)/2147483647;
    const size = stock.width = stock.height = 480;
    const surface = stock.getContext('2d');
    const print = surface.createImageData(size,size);
    const fibres = Array.from({length:size}, () => random()*2);
    for (let y=0; y<size; y++) {
      for (let x=0; x<size; x++) {
        const p = 4*(y*size+x);
        const base = 231 + 13*random() + fibres[x] + fibres[y];
        print.data[p] = base+2;
        print.data[p+1] = base+1;
        print.data[p+2] = base-1;
        print.data[p+3] = 255;
      }
    }
    surface.putImageData(print,0,0);
    return ctx.createPattern(stock,'repeat');
  }
  const grain = paper();

  function typeset() {
    const mobile = width<=height;
    const radius = mobile ? Math.min(width*.37,height*.227) : Math.min(width*.18,height*.297);
    const dx = Math.max(mobile ? 4.25 : 5.85, radius/33);
    const dy = dx*1.38;
    typeSize = dx*1.8;
    return texts.map((text,side) => {
      const cx = width*.5;
      const cy = height*(mobile ? .455 : .5);
      const cells = [];
      const cols = Math.ceil(1.37*radius/dx);
      const rows = Math.ceil(1.37*radius/dy);
      for (let j=-rows; j<=rows; j++) {
        for (let i=side ? 0 : -cols; i<(side ? cols : 0); i++) {
          const k = (i+cols+(j+rows)*13)%text.length;
          if (text[k]===' ') continue;
          const x = (i+.5)*dx/radius;
          const y = j*dy/radius;
          const r = Math.hypot(x,y);
          if (side ? Math.max(Math.abs(x),Math.abs(y))>1 : r>1.35) continue;
          const variation = Math.sin(i*473+j*89.1)*5801;
          const ink = variation - Math.floor(variation);
          cells.push({
            x,y,r,a:Math.atan2(y,x),ink,
            px:cx+radius*x, py:cy+radius*y, letter:text[k]
          });
        }
      }
      return {cells,cx,cy,radius,focusX:0,focusY:0};
    });
  }

  // Undulating lobes, with broad light gaps like folds in an ink wash.
  function organic(c,t) {
    const {x,y,r,a,ink} = c;
    const lobes = .94 + .15*Math.sin(3*a+t) + .126*Math.cos(5*a-t*.8)
      + .064*Math.sin(7*a+t*.6) + .032*Math.sin(11*a+t);
    // Join the two silhouettes at the top and bottom of the center seam.
    const edge = 1+(lobes-1)*Math.min(1,Math.abs(x)*3.2);
    const d = edge-r;
    if (d<0) return Math.max(0,.16+1.7*d)*ink;
    const fold = 4*x - 2.7*y + 2*Math.sin(3*y + t) - .94*Math.sin(4*x-t*.8);
    const curl = Math.cos(fold+t*.5) + .45*Math.sin(8*r+2*x+t);
    const light = Math.exp(-2*(curl-.73)**2);
    return (1-.83*light + .14*Math.sin(8*d-t))*Math.min(1,.72+9*d);
  }

  function follow(grid,side) {
    let x = (pointer.x-grid.cx)/grid.radius;
    let y = (pointer.y-grid.cy)/grid.radius;
    if (!side && (Math.abs(x)>=1.2 || Math.abs(y)>=1.2)) {
      x = -.5;
      y = 0;
    }
    const response = side ? .28 : .34;
    grid.focusX += (x-grid.focusX)*response;
    grid.focusY += (y-grid.focusY)*response;
  }

  function render(now) {
    ctx.fillStyle = grain;
    ctx.fillRect(0,0,width,height);
    ctx.font = typeSize+'px Press, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#0e0e12';
    for (let side=0; side<2; side++) {
      const t = now*(side ? .00022 : .00046);
      const amount = lit[side];
      const grid = grids[side];
      const reacting = amount>.04 && !motion.matches;
      if (reacting) follow(grid,side);
      for (const cell of grid.cells) {
        const dx = cell.x-grid.focusX, dy = cell.y-grid.focusY;
        if (side) {
          // Only a few nearby letters quietly resolve into binary.
          const proximity = reacting ? amount*Math.exp(-65*(dx*dx+dy*dy)) : 0;
          const digit = proximity > .32+cell.ink*.76;
          const glyph = digit ? String(Math.floor(cell.ink*31+t*4)%2) : cell.letter;
          ctx.fillText(glyph,cell.px,cell.py);
        } else {
          const ripple = reacting ? amount*Math.exp(-4*(dx*dx+dy*dy)) : 0;
          const density = organic(cell,t+ripple*.85);
          if (density<.025) continue;
          ctx.globalAlpha = Math.min(1,density*(.83+cell.ink*.33));
          ctx.fillText(cell.letter,cell.px,cell.py);
        }
      }
      ctx.globalAlpha = 1;
    }
  }

  function animate(now) {
    if (now-last>=40 || motion.matches) {
      const key = document.body.dataset.active;
      for (let i=0; i<2; i++) {
        const target = Number(pointer.visible && key === (i ? 'code' : 'art'));
        lit[i] += (target-lit[i])*(motion.matches ? 1 : (i ? .18 : .29));
      }
      render(motion.matches ? 0 : now);
      last = now;
    }
    if (!motion.matches) frame = requestAnimationFrame(animate);
  }

  function resize() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    const scale = Math.min(devicePixelRatio,2,3000/width);
    canvas.width = Math.round(width*scale);
    canvas.height = Math.round(height*scale);
    ctx.scale(scale,scale);
    grids = typeset();
    last = -100;
    cancelAnimationFrame(frame);
    animate(performance.now());
  }
  function scheduleResize() {
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(resize);
  }
  window.addEventListener('pointermove',track);
  window.addEventListener('keydown',resetPointer);
  window.addEventListener('resize',scheduleResize);
  motion.addEventListener('change',scheduleResize);
  document.fonts.load('14px Press').then(resize,resize);
}
