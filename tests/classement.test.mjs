import { test } from 'node:test'
import assert from 'node:assert/strict'
import { identifier, indication, estimer, reunir } from '../src/classement.ts'
import { readFileSync } from 'node:fs'

test('Le prompt et le classement utilisent les mêmes étiquettes', () => {
  const prompt = readFileSync(new URL('../src/transcription.txt', import.meta.url), 'utf8')
  for (const famille of ['Basses', 'Accords', 'Riffs', 'Licks', 'Turnarounds', 'Mixtes']) {
    assert.ok(prompt.includes('['+famille+']'))
    assert.deepEqual(identifier('['+famille+'] En do'), {nom:'En do', famille})
  }
  assert.equal(indication('Lick_02'), 'Licks')
  assert.equal(indication('Riff et turnaround'), 'Mixtes')
  assert.equal(indication('Griffon'), undefined)
  assert.equal(identifier('[Riff + Lick] Mélange').famille,'Mixtes')
  assert.equal(reunir('Basses','Accords'), 'Mixtes')
})

test('Sans étiquette, distingue motif accompagné, phrase, basse, accords et alternance', () => {
  const jouer = (...mesures) => mesures.flatMap((mesure,i) => mesure.map(accord => ({
    mesure:i, notes:accord.map(hauteur => ({hauteur,gauche:hauteur<60}))
  })))
  const motif = [[48,63],[55,65],[48,67]]
  const accords = [[48,60,64,67],[55,62,65,69]]
  assert.equal(estimer(jouer([[48],[55],[57]])), 'Basses')
  assert.equal(estimer(jouer(accords)), 'Accords')
  assert.equal(estimer(jouer(motif)), 'Licks')
  assert.equal(estimer(jouer(motif,motif)), 'Riffs')
  assert.equal(estimer(jouer(motif,accords)), 'Mixtes')
})
