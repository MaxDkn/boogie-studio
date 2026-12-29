import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writeMidi } from 'midi-file'
import { ouvrirMidi } from '../src/midi.ts'

const note = (noteNumber, velocity, deltaTime = 0, channel = 0) =>
  ({ type: velocity ? 'noteOn' : 'noteOff', noteNumber, velocity, deltaTime, channel })
const pedale = (value, deltaTime = 0) => ({ type: 'controller', channel: 0, controllerType: 64, value, deltaTime })
const fichier = (...tracks) => Uint8Array.from(writeMidi({
  header: { format: tracks.length === 1 ? 0 : 1, ticksPerBeat: 480 },
  tracks: tracks.map(t => [...t, { type: 'endOfTrack', deltaTime: 0 }])
}, {useByte9ForNoteOff: true}))

test('Deux pistes, sustain indépendant, changement de tempo et accord décalé', () => {
  const octets = fichier([{type:'setTempo', microsecondsPerBeat: 1000000, deltaTime:480}],
    [pedale(127), note(48, 36), note(60, 110, 12, 1), note(48, 0, 228), note(60, 0, 240, 1), pedale(0,480)])
  const piste = ouvrirMidi('Test', octets)
  assert.deepEqual(Uint8Array.from(atob(piste.midi), x=>x.charCodeAt(0)),octets)
  assert.equal(piste.jeu.etapes.length, 1)
  const [a,b] = piste.jeu.etapes[0].notes
  assert.deepEqual([a.velocite,a.debut,a.relache,a.fin],[36,0,.25,1.5])
  assert.deepEqual([b.velocite,b.debut,b.relache,b.fin],[110,.0125,.5,.5])
})
test('Notes répétées, double croche, changement de signature et silence', () => {
  const m = ouvrirMidi('Test',fichier([
    {type:'timeSignature',numerator:3,denominator:4,deltaTime:0,metronome:24,thirtyseconds:8},
    note(48,90), note(48,0,10), note(48,50,5),note(48,0,120),
    {type:'timeSignature',numerator:4,denominator:4,deltaTime:1305,metronome:24,thirtyseconds:8},
    note(108,96,1920),note(108,0,120)]))
  assert.deepEqual(m.mesures.map(m => m.signature),['3/4','4/4','4/4'])
  assert.deepEqual(m.jeu.etapes.map(e=>e.notes.length),[1,1,0,1])
  assert.equal(m.jeu.etapes[1].notes[0].noires,.25)
  assert.equal(m.jeu.duree,3.625)
})
test('Fichiers incomplets et pistes de percussion seules', () => {
  assert.throws(()=>ouvrirMidi('Test', fichier([note(60,90)]).slice(0,-2)),/incomplet/)
  assert.throws(()=>ouvrirMidi('Test', fichier([note(50,90,0,9)])),/Aucune note/)
})

test('Deux pistes distinctes conservent leurs mains en traversant le do central', () => {
  const piste = ouvrirMidi('Piano',fichier(
    [note(36,80),note(36,0,480),note(62,80),note(62,0,480)],
    [note(84,80),note(84,0,480),note(59,80),note(59,0,480)]))
  assert.deepEqual(piste.jeu.etapes.map(e=>e.tempsMesure),[0,1])
  assert.deepEqual(piste.jeu.etapes.map(e=>e.notes.map(n=>n.gauche)),[[true,false],[true,false]])
})
