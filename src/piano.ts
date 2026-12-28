import { Channel, invoke, isTauri } from '@tauri-apps/api/core'
import type { Morceau, Note } from './jeu'

export function connecter(recevoir: (n: number) => void, indisponible: () => void) {
  let actif = true
  const transmettre = (n: number) => { if (actif) recevoir(n) }
  const erreur = () => { if (actif) indisponible() }

  if (isTauri()) {
    const canal = new Channel<number>()
    canal.onmessage = transmettre
    invoke('ecouter_midi', { canal }).catch(erreur)
    return () => {
      actif = false
      void invoke('fermer_midi')
    }
  }

  const ecoute = new AbortController()
  if (!navigator.requestMIDIAccess) erreur()
  else navigator.requestMIDIAccess().then(midi => {
    if (!actif) return
    const options = { signal: ecoute.signal }
    function touche({ data }: MIDIMessageEvent) {
      if (data && (data[0] & 0xf0) === 0x90 && data[2] > 0) transmettre(data[1])
    }
    function brancher() {
      midi.inputs.forEach(entree => entree.addEventListener('midimessage', touche, options))
    }
    brancher()
    midi.addEventListener('statechange', brancher, options)
  }).catch(erreur)
  return () => { actif = false; ecoute.abort() }
}

const sons = import.meta.glob<string>('./salamander/*.mp3', { eager: true, query: '?inline', import: 'default' })
const cache = new Map<string, Promise<AudioBuffer>>()
let audio: AudioContext | undefined
function contexte() {
  audio ??= new AudioContext()
  if (audio.state === 'suspended') void audio.resume()
  return audio
}

function echantillon(ctx: AudioContext, n: Note) {
  const centre = 3 * Math.round(n.hauteur / 3)
  const couche = n.velocite < 55 ? 4 : n.velocite < 92 ? 9 : 14
  const cle = './salamander/' + centre + '-' + couche + '.mp3'
  if (!cache.has(cle)) {
    const octets = Uint8Array.from(atob(sons[cle].split(',')[1]), c => c.charCodeAt(0))
    cache.set(cle, ctx.decodeAudioData(octets.buffer).catch(erreur => {
      cache.delete(cle)
      throw erreur
    }))
  }
  return cache.get(cle)!
}

function jouer(ctx: AudioContext, sortie: AudioNode, n: Note, son: AudioBuffer, t: number, fin: number) {
  const source = ctx.createBufferSource()
  source.buffer = son
  source.playbackRate.value = 2 ** ((n.hauteur - 3 * Math.round(n.hauteur / 3)) / 12)
  const volume = ctx.createGain()
  const niveau = .52 * (n.velocite / 127) ** 1.4 * (n.gain ?? 1)
  const relache = Math.max(t + .025, fin)
  volume.gain.setValueAtTime(niveau, t)
  volume.gain.setTargetAtTime(0, relache, n.hauteur < 55 ? .065 : .043)
  source.connect(volume)
  volume.connect(sortie)
  source.start(t)
  source.stop(relache + .36)
  return source
}

export async function sonner(hauteur: number) {
  const ctx = contexte()
  const n = { hauteur, debut: 0, relache: .48, fin: .48, velocite: 88, gauche: hauteur < 60, noires: 1 }
  const son = await echantillon(ctx,n)
  jouer(ctx, ctx.destination, n, son, ctx.currentTime, ctx.currentTime + n.fin)
}

export function ecouter(m: Morceau, avancer: (p: number, touches: Note[]) => void, fin: () => void,
    position = 0, erreur?: (s: string) => void, horloge?: (secondes: number) => void) {
  const ctx = contexte()
  const bus = ctx.createGain()
  const limiteur = ctx.createDynamicsCompressor()
  limiteur.threshold.value = -9
  limiteur.ratio.value = 5
  bus.connect(limiteur)
  limiteur.connect(ctx.destination)
  const { etapes, duree } = m.jeu
  const debut = position === 0 ? 0 : etapes[position].debut
  const notes = etapes.slice(position).flatMap(e => e.notes)
  const sources = new Set<AudioBufferSourceNode>()
  let annule = false, minuterie = 0
  async function lancer() {
    const sons = await Promise.all(notes.map(n => echantillon(ctx, n)))
    if (annule) return
    const origine = ctx.currentTime + .025 - debut
    let i = 0, p = position, attaque = 0, prochaineMaj = 0
    let touches: Note[] = []
    function boucle() {
      if (annule) return
      const t = ctx.currentTime - origine
      if (t >= duree + .13) return fin()
      if (horloge && t >= prochaineMaj) {
        horloge(Math.min(t, duree))
        prochaineMaj = t + .1
      }
      while (i < notes.length && notes[i].debut < t + .18) {
        const n = notes[i]
        if (n.fin > t) {
          const s = jouer(ctx, bus, n, sons[i], origine + n.debut, origine + n.fin)
          sources.add(s)
          s.onended = () => sources.delete(s)
        }
        i++
      }
      const avant = touches.length
      touches = touches.filter(n => n.relache > t)
      let changement = touches.length !== avant
      while (attaque < notes.length && notes[attaque].debut <= t) {
        const n = notes[attaque++]
        if (n.relache > t) touches.push(n)
        changement = true
      }
      while (p + 1 < etapes.length && etapes[p+1].debut <= t) {
        p++
        changement = true
      }
      if (changement) avancer(p, touches)
      minuterie = window.setTimeout(boucle, 16)
    }
    boucle()
  }
  lancer().catch(() => {
    if (!annule) { erreur?.('Impossible de charger le piano.'); fin() }
  })
  return () => {
    annule = true
    clearTimeout(minuterie)
    bus.gain.setTargetAtTime(0, ctx.currentTime, .008)
    for (const source of sources) source.stop(ctx.currentTime + .05)
    window.setTimeout(() => { bus.disconnect(); limiteur.disconnect() }, 80)
  }
}
