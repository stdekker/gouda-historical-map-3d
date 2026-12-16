// Repeat sizes in metres. Keep an even number of courses for the half bond.
export const surfaces = {
  brick: { columns: 12, rows: 32, width: 2.64, height: 2.40 },
  tile: { columns: 12, rows: 10, width: 2.64, height: 3.2 },
  cobble: { columns: 16, rows: 22, width: 3.52, height: 3.52 },
};

function hash(x, y, seed) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + seed;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const clamp = x => Math.min(1, Math.max(0, x));
const fract = x => x - Math.floor(x);

// Generate colour variation and relief together. The original material or
// instance supplies the fired clay / stone colour, even on tinted houses.
export function surfacePixels(kind, size = 512) {
  const { columns, rows } = surfaces[kind];
  const color = new Uint8ClampedArray(size*size*4);
  const relief = new Float32Array(size*size);
  const normal = new Uint8ClampedArray(color.length);
  const tile = kind === 'tile', stone = kind === 'cobble';
  for (let y = 0; y < size; y++) {
    const v = y/size*rows;
    const row = Math.floor(v);
    const shift = tile ? 0 : (row%2)*.5 + (stone ? hash(row,0,7)*.34 : 0);
    for (let x = 0; x < size; x++) {
      const i = y*size+x;
      const grain = hash(x,y,1650)-.5;
      const u = x/size*columns+shift;
      const col = Math.floor(u)%columns;
      const variation = hash(col,row,341)-.5;
      const warmth = hash(row,col,521)-.5;
      const a = fract(u), b = fract(v);
      let light, joint = 0;
      if (tile) {
        // Dutch S-shaped pantiles, rolled lip on the left and overlapping toe.
        const roll = .5+.5*Math.cos((a-.16)*Math.PI*2);
        const lip = Math.pow(roll,3);
        const edge = clamp(b*18)*clamp((1-b)*10);
        relief[i] = .52*lip+.18*roll+.24*(1-b)+.09*edge;
        light = .81+.22*variation+.10*lip-.31*(1-edge)-.15*Math.pow(1-a,10);
      } else {
        // Rounded, variably worn corners. A fine lime joint on brick and
        // a wider, dark sand bed between the more uneven street stones.
        const dx = Math.abs(a-.5+variation*(stone ? .095 : .018));
        const dy = Math.abs(b-.5+warmth*(stone ? .068 : .022));
        const r = stone ? .18+.14*warmth : .052;
        const sx = dx-.47+r, sy = dy-.45+r;
        const dist = r-Math.sqrt(Math.max(0,sx)**2+Math.max(0,sy)**2)
          -Math.min(0,Math.max(sx,sy))+grain*(stone ? .038 : .025);
        const face = clamp(dist*(stone ? 7 : 13));
        joint = 1-clamp(dist*24+.5);
        relief[i] = face*(stone ? .86-.95*(dx*dx+dy*dy)+.16*variation : .45+.06*variation);
        light = (.8+.34*variation+.07*face)*(1-joint)+(stone ? .41 : .98)*joint;
      }
      const base = light+grain*(stone ? .13 : .09);
      const lime = kind === 'brick' ? joint : 0;
      color[4*i] = 255*(base+warmth*.05-.22*lime);
      color[4*i+1] = 255*base*(kind === 'brick' ? .61+.39*lime : 1);
      color[4*i+2] = 255*(base-warmth*.09)*(kind === 'brick' ? .42+.58*lime : 1);
      color[4*i+3] = 255;
    }
  }
  // Wrap derivatives across the tile edges too.
  for (let y=0; y<size; y++) for (let x=0; x<size; x++) {
    const i = y*size+x;
    const strength = tile ? 4 : stone ? 1.6 : .88;
    const dx = (relief[y*size+(x+size-1)%size]-relief[y*size+(x+1)%size])*strength;
    const dy = (relief[((y+size-1)%size)*size+x]-relief[((y+1)%size)*size+x])*strength;
    const scale = 127/Math.sqrt(1+dx*dx+dy*dy);
    normal.set([128+dx*scale,128+dy*scale,128+scale,255],4*i);
  }
  return { color: new Uint8Array(color.buffer), normal: new Uint8Array(normal.buffer), size };
}
