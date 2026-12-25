// The Summary sheet of a download from Isometric gen. All lists here are invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readXlsx, writeXlsx } from '../../js/core/xlsx.js';
import { sheetOf } from '../../js/iso/model-hand.js';
import { viewOf } from '../../js/iso/model-view.js';
import { addRows, newState, rowsOf, setHidden, setItem, setPath, setSettings, unjoin } from '../../js/iso/model.js';
import { sheetWorkbook } from '../../js/iso/summary.js';
import { tableOf } from '../../js/iso/sections.js';
import { ORDINARY, randomLists } from './iso-helpers.mjs';

/** The Summary of a state, as the page downloads it: its blocks by title, each a list of rows as objects. */
async function summaryOf(state) {
  const { rows, pipeIds } = rowsOf(state);
  const view = viewOf(state, pipeIds);
  const { table } = sheetOf(state).sheet;
  const bytes = await writeXlsx(sheetWorkbook(rows, table, view));
  const [, summary] = (await readXlsx(bytes)).sheets;
  const blocks = {};
  for (let i = 1; i < summary.rows.length; i++) {
    if (summary.rows[i].length || !summary.rows[i + 1]) continue;
    const title = summary.rows[i + 1][0];
    let at = i + 2;
    const line = summary.rows[at].includes('Distance (m)') ? '' : summary.rows[at++][0];
    const head = summary.rows[at];
    const lines = [];
    for (at += 1; summary.rows[at]?.length; at++) lines.push(Object.fromEntries(head.map((name, k) => [name, summary.rows[at][k] ?? ''])));
    blocks[title] = { line, total: lines.pop(), lines };
  }
  return { blocks, table, rows };
}

const COUNTS = ['90\u00b0', '45\u00b0', 'Tees straight', 'Tees branch'];
const countsOf = (c) => [c.count90, c.count45, c.teesStraight, c.teesBranch];
const figuresOf = (line) => COUNTS.map((name) => Number(line[name]));
const sum = (sections) => sections.reduce((all, s) => all.map((v, i) => v + countsOf(s.counts)[i]), [0, 0, 0, 0]);
const metres = (sections) => sections.reduce((all, s) => all + (s.distance ?? 0), 0);

/** The first block is the table of the sheet, line for line; the second is the whole list. */
async function check(state, context) {
  const { blocks, table, rows } = await summaryOf(state);
  const shown = blocks['Table on the sheet'];
  assert.deepEqual(shown.lines.map((l) => [l.Section, l.Floor, l.DN, ...figuresOf(l)]),
    table.sections.map((s) => [s.name, s.floor || '-', String(s.dn ?? '-'), ...countsOf(s.counts)]), context);
  for (const [i, s] of table.sections.entries()) {
    const line = shown.lines[i];
    assert.equal(line['Distance (m)'] === '', s.distance === null, context);
    assert.ok(Math.abs(Number(line['Distance (m)']) - (s.distance ?? 0)) <= 0.005 + 1e-9, context);
    assert.equal(line.Note, s.incomplete ? 'Some lengths are not known' : '', context);
  }
  assert.deepEqual(figuresOf(shown.total), sum(table.sections), context);
  const whole = tableOf(rows).sections;
  const all = blocks['By floor and DN'];
  assert.deepEqual(figuresOf(all.total), sum(whole), context);
  assert.ok(Math.abs(Number(all.total['Distance (m)']) - metres(whole)) <= 0.005 + 1e-9, context);
  const keys = [...new Set(whole.map((s) => `${s.floor || '-'}|${s.dn ?? '-'}`))];
  assert.deepEqual(all.lines.map((l) => `${l.Floor}|${l.DN}`), keys, context);
  return { blocks, table };
}

test('the summary equals the table on the sheet, for ordinary and random lists, with and without risers', async () => {
  let checked = 0;
  for (const rows of [...Object.values(ORDINARY), ...randomLists(200, 11)]) {
    const state = addRows(newState(), rows, 'a.csv');
    await check(state, JSON.stringify(rows));
    await check(setSettings(state, { showRisers: false }), JSON.stringify(rows));
    checked += 1;
  }
  assert.ok(checked > 100);
});

test('a path and hidden routes change the table block only, and a line says so', async () => {
  const state = addRows(newState(), ORDINARY.floors, 'a.csv');
  const plain = await check(state);
  assert.equal(plain.blocks['Table on the sheet'].line, '');
  const branch = state.pieces.find((p) => p.name === 'Branch A');
  const hidden = await check(setHidden(state, branch.id, true));
  assert.equal(hidden.blocks['Table on the sheet'].line, 'Hidden floors and routes are left out of this table.');
  assert.deepEqual(hidden.blocks['By floor and DN'], plain.blocks['By floor and DN']);
  assert.ok(hidden.table.sections.length < plain.table.sections.length);
  const [first] = state.pieces;
  const path = await check(setPath(state, { pipe: first.pipes[0].id, at: 'start' }, { pipe: branch.pipes.at(-1).id, at: 'end' }).state);
  assert.equal(path.blocks['Table on the sheet'].line, 'A path is picked, so only its pipes are in this table.');
  assert.deepEqual(path.blocks['By floor and DN'], plain.blocks['By floor and DN']);
});

test('a set of pumps counts as in the table', async () => {
  const state = addRows(newState(), ORDINARY.simple, 'a.csv');
  const [piece] = state.pieces;
  const { blocks } = await check(setItem(state, piece.id, 'start', { pumps: 3, join: 'Centre' }));
  const before = (await check(state)).blocks;
  assert.equal(Number(blocks['By floor and DN'].total['Tees branch']), Number(before['By floor and DN'].total['Tees branch']) + 1);
});

test('after an unjoin that the path cannot cross, the table is the whole sheet and no line says a path is picked', async () => {
  const state = addRows(newState(), ORDINARY.floors, 'a.csv');
  const branch = state.pieces.find((p) => p.name === 'Branch A');
  const [first] = state.pieces;
  const picked = setPath(state, { pipe: first.pipes[0].id, at: 'start' }, { pipe: branch.pipes.at(-1).id, at: 'end' }).state;
  const apart = unjoin(picked, branch.id).state;
  assert.ok(apart.path, 'the path is still picked');
  const { blocks } = await check(apart);
  assert.equal(blocks['Table on the sheet'].line, '');
});

test('the figures of both blocks stand in the same columns', async () => {
  const { rows } = rowsOf(addRows(newState(), ORDINARY.floors, 'a.csv'));
  const bytes = await writeXlsx(sheetWorkbook(rows, tableOf(rows)));
  const heads = (await readXlsx(bytes)).sheets[1].rows.filter((r) => r.includes('Distance (m)'));
  assert.equal(heads.length, 2);
  assert.equal(heads[0].indexOf('Distance (m)'), heads[1].indexOf('Distance (m)'));
  assert.equal(heads[0].indexOf('DN'), heads[1].indexOf('DN'));
});
