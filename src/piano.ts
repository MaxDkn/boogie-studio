import { Channel, invoke, isTauri } from '@tauri-apps/api/core'
import type { Morceau, Note } from './jeu'
import { parcours, type Curseur } from './lecture'

export function connecter(recevoir: (n: number, enfoncee:boolean) => void) {
  const ecoute = new AbortController()
  const { signal } = ecoute
  const transmettre = (n:number, enfoncee:boolean) => { if (!signal.aborted) recevoir(n, enfoncee) }

  if (isTauri()) {
    // Réévaluer les entrées au retour des réglages Bluetooth, sans scrutation périodique.
    const brancher = () => {
      const canal = new Channel<[number, boolean]>(([n, enfoncee]) => transmettre(n, enfoncee))
      void invoke('ecouter_midi', { canal }).catch(() => {})
    }
    brancher()
    window.addEventListener('focus', brancher, { signal })
    return () => {
      ecoute.abort()
      void invoke('fermer_midi').catch(() => {})
    }
  }

  async function brancherWeb() {
    if (!navigator.requestMIDIAccess) return
    const midi = await navigator.requestMIDIAccess()
    if (signal.aborted) return
    function touche({ data }: MIDIMessageEvent) {
      if (!data || data.length < 3) return
      const type = data[0] & 0xf0
      if (type === 0x90 || type === 0x80) transmettre(data[1], type === 0x90 && data[2] > 0)
    }
    function brancher() {
      midi.inputs.forEach(entree => entree.addEventListener('midimessage', touche, { signal }))
    }
    brancher()
    midi.addEventListener('statechange', brancher, { signal })
    signal.addEventListener('abort', () => {
      midi.inputs.forEach(entree => { void entree.close().catch(() => {}) })
    }, { once:true })
  }
  // L'accès MIDI est facultatif. Le clavier à l'écran reste toujours disponible.
  void brancherWeb().catch(() => {})
  return () => ecoute.abort()
}

const sons = import.meta.glob<string>('./salamander/*.mp3', { eager: true, query: '?inline', import: 'default' })
const cache = new Map<string, Promise<AudioBuffer>>()
let audio: AudioContext | undefined
export function contexte() {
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

function jouer(ctx: AudioContext, sortie: AudioNode, n: Note, son: AudioBuffer, t: number, fin: number, decalage = 0) {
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
  source.start(t, decalage * source.playbackRate.value)
  source.stop(relache + .36)
  return source
}

export async function sonner(hauteur: number) {
  const ctx = contexte()
  const n = { hauteur, debut: 0, relache: .48, fin: .48, velocite: 88, gauche: hauteur < 60, noires: 1 }
  const son = await echantillon(ctx,n)
  jouer(ctx, ctx.destination, n, son, ctx.currentTime, ctx.currentTime + n.fin)
}

type OptionsLecture = {
  depart: Curseur, marqueurs?: number[], boucler?: boolean, erreur: (s:string) => void, horloge?: (s:number) => void
}

export function ecouter(m: Morceau, avancer: (p: number, touches: Note[]) => void, interrompre: () => void,
    { depart, marqueurs = [], boucler = true, erreur, horloge }: OptionsLecture) {
  const ctx = contexte()
  const bus = ctx.createGain()
  // Séparer la basse pour changer de main sans interrompre les notes déjà programmées.
  const basse = ctx.createGain()
  basse.connect(bus)
  function reglerMains(droiteSeule:boolean) {
    basse.gain.setTargetAtTime(droiteSeule ? 0 : 1, ctx.currentTime, .004)
  }
  const limiteur = ctx.createDynamicsCompressor()
  limiteur.threshold.value = -9
  limiteur.ratio.value = 5
  bus.connect(limiteur)
  limiteur.connect(ctx.destination)
  const trajet = parcours(m.jeu, depart, marqueurs)
  const { debut, limite, premierTour, a, fin:borne, periode } = trajet
  const { etapes } = m.jeu
  const notes = etapes.flatMap(e => e.notes)
  const premier = notes.filter(n => n.debut < limite && n.fin > debut &&
    (depart.temps !== undefined || n.debut >= debut))
  const reprises = !boucler ? [] : marqueurs.length === 2 ? notes.filter(n => n.debut >= a && n.debut < borne) : notes
  const sources = new Set<AudioBufferSourceNode>()
  let annule = false, minuterie = 0, origine = Infinity
  const ecoule = () => Math.max(0, ctx.currentTime - origine)
  const curseur = () => trajet.curseur(ecoule())

  async function lancer() {
    const sons = new Map<Note,AudioBuffer>()
    await Promise.all([...new Set([...premier, ...reprises])].map(async n => {
      sons.set(n, await echantillon(ctx,n))
    }))
    if (annule) return
    origine = ctx.currentTime + .025
    let liste = premier, debutTour = debut, finTour = limite, date = origine
    let i = 0, prochaineMaj = 0, precedente = -1
    let touches: Note[] = [], groupe = premier, attaqueVisuelle = 0, dernierTemps = -1
    function actualiser() {
      if (annule) return
      const t = ecoule()
      if (!boucler && t >= premierTour) {
        interrompre()
        return
      }

      // Programmer aussi les attaques du tour suivant avant la limite audio.
      const horizon = ctx.currentTime + .18
      while (date < horizon) {
        while (i < liste.length) {
          const n = liste[i]
          const attaque = date + Math.max(0, n.debut-debutTour)
          if (attaque >= horizon) break
          const relache = date + Math.min(n.fin,finTour)-debutTour
          const maintenant = Math.max(ctx.currentTime, attaque)
          if (relache > maintenant) {
            const offset = Math.max(0, maintenant-date+debutTour-n.debut)
            const s = jouer(ctx,n.gauche ? basse : bus,n,sons.get(n)!,maintenant,relache,offset)
            sources.add(s)
            s.onended = () => sources.delete(s)
          }
          i++
        }
        if (!boucler || i < liste.length) break
        date = liste === premier ? origine + premierTour : date + periode
        liste = reprises
        debutTour = a
        finTour = borne
        i = 0
        if (date + periode < ctx.currentTime) date += Math.floor((ctx.currentTime-date)/periode)*periode
      }

      const { position, temps } = trajet.curseur(t)
      if (horloge && t >= prochaineMaj) {
        horloge(temps)
        prochaineMaj = t + .1
      }
      const passage = t >= premierTour ? reprises : premier
      if (passage !== groupe || temps < dernierTemps) {
        groupe = passage
        attaqueVisuelle = 0
        touches = []
        precedente = -1
      }
      dernierTemps = temps
      const actives = touches.filter(n => temps < n.relache)
      while (attaqueVisuelle < groupe.length && groupe[attaqueVisuelle].debut <= temps) {
        const n = groupe[attaqueVisuelle++]
        if (temps < n.relache) actives.push(n)
      }
      if (position !== precedente || actives.length !== touches.length || actives.some((n,k) => touches[k] !== n)) {
        avancer(position, actives)
        precedente = position
        touches = actives
      }
      minuterie = window.setTimeout(actualiser, 16)
    }
    actualiser()
  }
  void lancer().catch(() => {
    if (!annule) { erreur('Impossible de charger le piano.'); interrompre() }
  })
  function fermer() {
    annule = true
    clearTimeout(minuterie)
    bus.gain.setTargetAtTime(0, ctx.currentTime, .008)
    for (const source of sources) source.stop(ctx.currentTime + .05)
    window.setTimeout(() => { basse.disconnect(); bus.disconnect(); limiteur.disconnect() }, 80)
  }
  return { curseur, fermer, reglerMains }
}
