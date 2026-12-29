import { parseMidi, type MidiData } from 'midi-file'
import type { Note, Etape, MesureMidi, PisteMidi } from './jeu'

function lire(data: Uint8Array): MidiData {
  try {
    const vue = new DataView(data.buffer, data.byteOffset, data.byteLength)
    if (vue.getUint32(0) !== 0x4d546864 || vue.getUint32(4) !== 6) throw Error()
    let pos = 14
    for (let i = 0; i < vue.getUint16(10); i++) {
      if (vue.getUint32(pos) !== 0x4d54726b) throw Error()
      pos += 8 + vue.getUint32(pos + 4)
      if (pos > data.length) throw Error()
    }
    return parseMidi(data)
  } catch { throw Error('Fichier MIDI illisible ou incomplet.') }
}

export function ouvrirMidi(nom: string, data: Uint8Array, etude = false): PisteMidi {
  if (data.length > 3 * 1024 * 1024) throw Error('Fichier MIDI trop volumineux (3 Mo maximum).')
  const { header, tracks } = lire(data)
  const ppq = header.ticksPerBeat
  if (!ppq || header.format > 1) throw Error('Utilise un MIDI de type 0 ou 1 avec une division musicale.')
  // Deux pistes de piano bien séparées gardent leur portée lorsqu’elles croisent le do central.
  const registres = tracks.flatMap((piste,index) => {
    let somme = 0, nombre = 0
    for (const e of piste) {
      if (e.type !== 'noteOn' || e.channel === 9) continue
      somme += e.noteNumber
      nombre++
    }
    return nombre ? [{index, moyenne:somme/nombre}] : []
  }).sort((a,b) => a.moyenne - b.moyenne)
  const separees = registres.length === 2 && registres[0].moyenne < 60 && registres[1].moyenne >= 60
    && registres[1].moyenne - registres[0].moyenne >= 12
  const evenements = tracks.flatMap((piste,index) => {
    let tick = 0
    return piste.map(e => ({ tick: tick += e.deltaTime, e, index }))
  }).sort((a,b) => a.tick - b.tick)

  type Attaque = Note & { tick: number }
  const notes: Attaque[] = []
  const canaux = Array.from({length: 16}, () => ({
    touches: new Map<number, Attaque[]>(), tenues: [] as Attaque[], pedale: false,
    volume: 1, expression: 1,
  }))
  const tempos = [{ tick: 0, date: 0, pas: .5 / ppq }]
  const signatures = [{ tick: 0, n: 4, d: 4 }]
  let dernierTick = 0
  for (const {tick, e, index} of evenements) {
    if (e.deltaTime < 0) throw Error('Délai MIDI invalide.')
    dernierTick = tick
    const tempo = tempos[tempos.length - 1]
    const date = tempo.date + (tick - tempo.tick) * tempo.pas
    if (e.type === 'setTempo') {
      if (!e.microsecondsPerBeat) throw Error('Tempo invalide.')
      tempos.push({tick, date, pas: e.microsecondsPerBeat / 1e6 / ppq})
    }
    if (e.type === 'timeSignature') {
      const {numerator: n, denominator: d} = e
      if (!n || !d || d > 128) throw Error('Signature rythmique invalide.')
      signatures.push({tick,n,d})
    }
    if (!('channel' in e) || e.channel === 9) continue
    const canal = canaux[e.channel]
    if (e.type === 'controller') {
      if (e.controllerType === 7) canal.volume = e.value / 127
      if (e.controllerType === 11) canal.expression = e.value / 127
      if (e.controllerType === 64 || e.controllerType === 121) {
        canal.pedale = e.controllerType === 64 && e.value >= 64
        if (!canal.pedale) canal.tenues.splice(0).forEach(n => n.fin = date)
      }
    }
    if (e.type !== 'noteOn' && e.type !== 'noteOff') continue
    const hauteur = e.noteNumber
    if (!(hauteur >= 21 && hauteur <= 108)) throw Error('Note hors des 88 touches du piano.')
    const file = canal.touches.get(hauteur) ?? []
    if (e.type === 'noteOn') {
      if (!e.velocity || e.velocity > 127) throw Error('Vélocité invalide.')
      const note = { hauteur, tick, debut: date, relache: -1, fin: -1, noires: 0,
        gauche: etude ? e.channel === 1 : separees ? index === registres[0].index : hauteur < 60,
        velocite: e.velocity, gain: canal.volume * canal.expression }
      notes.push(note)
      file.push(note)
      canal.touches.set(hauteur, file)
    } else {
      const note = file.shift()
      if (!note) continue
      note.relache = date
      note.noires = (tick - note.tick) / ppq
      if (canal.pedale) canal.tenues.push(note)
      else note.fin = date
    }
  }
  if (!notes.length) throw Error('Aucune note de piano dans ce MIDI.')
  const dernier = tempos[tempos.length - 1]
  const finFichier = dernier.date + (dernierTick - dernier.tick) * dernier.pas
  let duree = 0
  for (const note of notes) {
    if (note.relache < 0) {
      note.relache = Math.max(note.debut + .15, finFichier)
      note.noires = Math.max(.25, (dernierTick - note.tick) / ppq)
    }
    if (note.fin < 0) note.fin = Math.max(note.relache, finFichier)
    duree = Math.max(duree, note.fin, note.debut + .03)
  }
  let it = 0, is = 0, inote = 0
  function secondes(tick: number) {
    while (tempos[it + 1]?.tick <= tick) it++
    const t = tempos[it]
    return t.date + (tick - t.tick) * t.pas
  }
  const mesures: MesureMidi[] = []
  const etapes: Etape[] = []
  let debut = 0, tick = 0
  while (debut < duree - .000001 || inote < notes.length) {
    if (mesures.length > 12000) throw Error('Trop de mesures dans ce fichier.')
    while (signatures[is + 1]?.tick <= tick) is++
    const { n, d } = signatures[is]
    const suivant = Math.min(tick + ppq * 4 * n / d, signatures[is + 1]?.tick ?? Infinity)
    const fin = secondes(suivant)
    const mesure = mesures.length
    const premiere = etapes.length
    mesures.push({debut, fin, premiere, signature: n + '/' + d})
    let groupe: Etape | undefined
    while (inote < notes.length && notes[inote].tick < suivant) {
      const note = notes[inote++]
      if (!groupe || note.debut - groupe.debut > .026 || groupe.notes.some(n => n.hauteur === note.hauteur)) {
        groupe = { debut: note.debut, mesure, tempsMesure: (note.tick-tick)/ppq, notes: [] }
        etapes.push(groupe)
      }
      groupe.notes.push(note)
    }
    if (!groupe) etapes.push({debut, mesure, notes: []})
    tick = suivant
    debut = fin
  }
  let brut = ''
  for (let i=0; i<data.length; i+=8192) brut += String.fromCharCode(...data.subarray(i,i+8192))
  if (etude) duree = mesures[mesures.length - 1].fin
  return { famille: 'Riffs', id: '', origine: 'midi', nom, midi: btoa(brut), mesures, jeu: { etapes, duree } }
}
