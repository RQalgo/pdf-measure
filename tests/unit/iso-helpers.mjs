// Invented pipe lists for the Isometric gen tests.

import assert from 'node:assert/strict';
import { COLUMNS, readPipeList } from '../../js/iso/pipe-list.js';

/** Rows from lines in the standard column order: No, Floor, Route, Direction, Length, DN, End, Branch, From. */
export function listOf(...lines) {
  const out = readPipeList([COLUMNS.join(','), ...lines].join('\n'));
  assert.deepEqual(out.errors, []);
  return out.rows;
}

export const ORDINARY = {
  simple: listOf('1,B1,Route 1,N,3.2,100,Elbow 90,,Pump', '2,B1,Route 1,E,8,100,Tee,S,', '3,B1,Route 1,E,4.5,100,Elbow 90,,',
    '4,B1,Route 1,S,6,100,Elbow 90,,', '5,B1,Route 1,E,2,100,Fitting,,'),
  tank: listOf('1,B1,Route 1,E,4,100,Elbow 90,,Pump', '2,B1,Route 1,N,9,100,Tee,W,', '3,B1,Route 1,N,3,100,Elbow 90,,',
    '4,Riser,,Up,18,100,Elbow 90,,', '5,Roof,Route 2,E,12,100,Elbow 90,,', '6,Roof,Route 2,S,4,100,Elbow 90,,', '7,Roof,Route 2,Down,1,100,Tank,,'),
  booster: listOf('1,L5,Route 1,N,2,150,Elbow 90,,Pump', '2,L5,Route 1,E,5,150,Tee,N,', '3,L5,Route 1,E,3,150,Tee,N,', '4,L5,Route 1,E,6,100,Tee,S,',
    '5,L5,Route 1,E,4,80,Elbow 90,,', '6,Riser,,Down,6,80,Elbow 90,,', '7,L4,Route 1,S,7,80,Tee,E,', '8,L4,Route 1,S,3,50,Fitting,,'),
  floors: listOf('1,B1,Main,E,5,100,Elbow 90,,Pump', '2,B1,Main,N,6,100,Elbow 90,,', '3,Riser,,Up,4,100,Tee,E,', '4,Riser,,Up,4,100,Tee,E,',
    '5,Riser,,Up,4,80,Elbow 90,,', '6,L3,Main,E,9,80,Elbow 90,,', '7,L3,Main,S,4,80,Fitting,,',
    '8,L1,Branch A,E,7,50,Elbow 90,,3', '9,L1,Branch A,S,5,50,Fitting,,', '10,L2,Branch B,E,11,50,Fitting,,4'),
  pieces: listOf('1,B1,Suction,N,3,150,Elbow 90,,Tank', '2,B1,Suction,E,6,150,Pump,,', '3,B1,Discharge,E,2,100,Elbow 90,,Pump', '4,B1,Discharge,N,7,100,Tee,E,',
    '5,B1,Discharge,N,,100,Fitting,,', '6,L1,Route 9,E,5,80,Elbow 90,,Start', '7,Riser,,Down,3,80,Elbow 90,,', '8,B1,Route 9,S,4,80,,,'),
  diagonals: listOf('1,G,Route 1,N,5,100,Elbow 45,,Pump', '2,G,Route 1,NE,4,100,Elbow 45,,', '3,G,Route 1,E,6,100,Elbow 45,,', '4,G,Route 1,SE,5,100,Elbow 45,,',
    '5,G,Route 1,S,4,100,Elbow 45,,', '6,G,Route 1,SW,7,100,Elbow 45,,', '7,G,Route 1,W,3,100,Elbow 45,,', '8,G,Route 1,NW,4,100,Fitting,,'),
};

/** Lists put together at random, the same every run: paths, branches, risers, new pieces, blanks and every symbol. */
export function randomLists(count, seed = 7) {
  let state = seed;
  const rnd = () => { state = (state * 1103515245 + 12345) % 2147483648; return state / 2147483648; };
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  return Array.from({ length: count }, () => {
    const rows = [];
    const tees = [];
    const size = 1 + Math.floor(rnd() * 25);
    for (let i = 0; i < size; i++) {
      const riser = rnd() < 0.15;
      const end = pick(['', '', 'Elbow 90', 'Elbow 45', 'Tee', 'Tee (branch)', 'None', 'Pump', 'Tank', 'Fitting']);
      let from = '';
      if (i === 0 || rnd() < 0.05) from = pick(['Start', 'Pump', 'Tank']);
      else if (tees.length && rnd() < 0.2) from = pick(tees);
      rows.push({
        no: i + 1, floor: riser ? 'Riser' : pick(['B1', 'L1', 'L2']), route: pick(['Route 1', 'Route 2', '']),
        direction: riser ? pick(['Up', 'Down']) : pick(['N', 'N', 'E', 'E', 'S', 'W', 'NE', 'SE', 'SW', 'NW', 'Up', 'Down']),
        length: rnd() < 0.1 ? null : rnd() < 0.1 ? 0 : Math.round(rnd() * 200) / 10, dn: pick([100, 100, 80, null]), end,
        branch: end.startsWith('Tee') ? pick(['', 'N', 'E', 'S', 'W', 'Up', 'NE']) : '', from,
      });
      if (end.startsWith('Tee')) tees.push(i + 1);
    }
    return rows;
  });
}
