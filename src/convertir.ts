import { writeMidi, type MidiEvent } from 'midi-file'
import { attaque, tempo, secondeParTemps, type Etude, type Mesure } from './apercu'
import { arranger, type Fiche } from './jeu'

function interpretation(e: Etude) {
  const resolution = 960
  const { jeu } = arranger(e)
  const pistes = [0,1].map(channel => {
    const liste: { tick: number, event: MidiEvent }[] = []
    const ticks = (s: number) => Math.round(s * resolution / secondeParTemps)
    for (const groupe of jeu.etapes) for (const n of groupe.notes) {
      if (Number(n.gauche) !== channel) continue
      const info = { channel, noteNumber: n.hauteur, deltaTime: 0 }
      liste.push({ tick: ticks(n.debut), event: { ...info, type:'noteOn', velocity:n.velocite } },
        { tick: ticks(n.relache), event: { ...info, type:'noteOff', velocity:0 } })
    }
    let avant = 0
    const piste = liste.sort((a,b) => a.tick-b.tick).map(({tick,event}) => {
      event.deltaTime = tick-avant
      avant = tick
      return event
    })
    piste.push({ type:'endOfTrack', deltaTime:ticks(jeu.duree)-avant })
    return piste
  })
  pistes[0].unshift({ type:'setTempo', microsecondsPerBeat:Math.round(secondeParTemps*1e6), deltaTime:0 },
    { type:'timeSignature', numerator:4, denominator:4, metronome:24, thirtyseconds:8, deltaTime:0 })
  const octets = writeMidi({header:{format:1,numTracks:2,ticksPerBeat:resolution}, tracks:pistes})
  return btoa(octets.map(n => String.fromCharCode(n)).join(''))
}

export function hauteur(n: number) {
  const pas = 'CDDEEFGGAABB'[n % 12]
  const bemol = [1,3,6,8,10].includes(n%12) ? '<alter>-1</alter>' : ''
  return '<pitch><step>'+pas+'</step>'+bemol+'<octave>'+(Math.floor(n/12)-1)+'</octave></pitch>'
}

function portee(m: Mesure, staff: number) {
  let res = ''
  for (let i=0; i<8;) {
    const accord = staff === 2 ? [m.basse[i]] : attaque(m,i)
    const croche = staff === 2 || i%2 === 1 || attaque(m,i+1).length > 0
    const duree = croche ? 1 : 2
    const groupe = staff === 2 ? 4 : 2
    const lie = croche && (staff === 2 || attaque(m,i^1).length)
    const liaison = i%groupe === 0 ? 'begin' : i%groupe === groupe-1 ? 'end' : 'continue'
    ;(accord.length ? accord : [0]).forEach((n,j) => {
      res += '<note>' + (j ? '<chord/>' : '') + (n ? hauteur(n) : '<rest/>') +
        '<duration>'+duree+'</duration><voice>'+staff+'</voice><type>'+(croche?'eighth':'quarter')+
        '</type><staff>'+staff+'</staff>'+(lie && !j ? '<beam number="1">'+liaison+'</beam>' : '')+'</note>'
    })
    i += duree
  }
  return res
}

// Même présentation pour le catalogue et les partitions déduites d’un MIDI.
export function partitionPiano(nom:string, shuffle:boolean, bpm:number, divisions:number,
  mesures:{accord:string, droite:string, gauche:string}[]) {
  const intro = '<attributes><divisions>'+divisions+'</divisions><key><fifths>0</fifths></key>'+
    '<time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves>'+
    '<clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>'+
    '<direction placement="above"><direction-type><words>'+(shuffle?'Shuffle':'')+'</words></direction-type><sound tempo="'+bpm+'"/></direction>'
  const titre = nom.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  const lignes = mesures.map((m,i) => {
    const harmonie = /^[CFG]7$/.test(m.accord) ? '<harmony><root><root-step>'+m.accord[0]+
      '</root-step></root><kind text="7">dominant</kind></harmony>' : ''
    return '<measure number="'+(i+1)+'">'+(i?'':intro)+harmonie+m.droite+
      '<backup><duration>'+4*divisions+'</duration></backup>'+m.gauche+'</measure>'
  })
  return '<?xml version="1.0" encoding="UTF-8"?>\n<score-partwise version="4.0"><work><work-title>'+titre+
    '</work-title></work><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">\n'+
    lignes.join('\n')+'\n</part></score-partwise>'
}

function partition(e: Etude) {
  return partitionPiano(e.nom, !!e.shuffle, tempo, 2, e.mesures.map(m => ({
    accord:m.accord, droite:portee(m,1), gauche:portee(m,2)
  })))
}

export function convertir(e: Etude, id: string, origine: 'catalogue' | 'json'): Fiche {
  return { id, origine, nom:e.nom, famille:e.famille, midi:interpretation(e), xml:partition(e) }
}
