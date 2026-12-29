import { hauteur, partitionPiano } from './convertir'
import type { Morceau, Note } from './jeu'
import grille from '../grille.json'

type Attaque = { note: Note, id: string }
type Case = Attaque[]
type Signe = { debut:number, duree:number, accord:Case }
const types: Record<number,string> = {1:'16th', 2:'eighth', 4:'quarter', 8:'half', 16:'whole'}

export function idMidi(position:number, numero:number) {
  return 'midi-'+position+'-'+numero
}

// Une case par double croche. Les petites différences de jeu restent dans le MIDI.
function rythme(cases:Case[]) {
  const signes:Signe[] = []
  for (let debut=0; debut<16;) {
    const accord = cases[debut]
    let fin = debut+1
    while (fin<16 && !cases[fin].length) fin++
    const espace = fin-debut
    const tenue = Math.max(0,...accord.map(a => a.note.noires*4))
    // Les croches piquées ou swinguées se lisent comme des croches régulières.
    const limite = !accord.length || espace<=2 ? espace : Math.min(espace, Math.max(2, Math.round(tenue)))
    const duree = [16,8,4,2,1].find(d => d<=limite &&
      (debut%d===0 || (accord.length && d===2 && debut%4===1)))!
    signes.push({debut,duree,accord})
    debut+=duree
  }
  return signes
}

function portee(cases:Case[], staff:number) {
  const signes = rythme(cases)
  const bemols = new Set<number>()
  return signes.map(({debut,duree,accord},i) => {
    let ligatures = ''
    for (let niveau=1; niveau<=2 && duree<=3-niveau && accord.length; niveau++) {
      const groupe = staff===2 && niveau===1 ? 8 : 4
      const relie = (s?:Signe) => s && s.accord.length && s.duree<=3-niveau &&
        Math.floor(s.debut/groupe)===Math.floor(debut/groupe)
      const avant = relie(signes[i-1]), apres = relie(signes[i+1])
      if (avant || apres) {
        const valeur = avant ? (apres ? 'continue' : 'end') : 'begin'
        ligatures += '<beam number="'+niveau+'">'+valeur+'</beam>'
      } else if (niveau===2 && ligatures) {
        ligatures += '<beam number="2">'+(debut%2 ? 'backward' : 'forward')+' hook</beam>'
      }
    }
    const valeur = '<duration>'+duree+'</duration><voice>'+staff+'</voice><type>'+types[duree]+'</type>'
    const fin = '<staff>'+staff+'</staff>'
    if (!accord.length) return '<note><rest/>'+valeur+fin+'</note>'
    return accord.map(({note,id},j) => {
      // <alter> définit la hauteur sonore. Verovio attend aussi le signe à imprimer.
      const n = note.hauteur
      const bemol = [1,3,6,8,10].includes(n%12)
      const rang = bemol ? n+1 : n
      const signe = bemol===bemols.has(rang) ? '' : '<accidental>'+(bemol?'flat':'natural')+'</accidental>'
      if (bemol) bemols.add(rang)
      else bemols.delete(rang)
      return '<note id="'+id+'">'+(j?'<chord/>':'')+hauteur(n)+valeur+signe+fin+(j?'':ligatures)+'</note>'
    }).join('')
  }).join('')
}

function octave(type:'down'|'stop') {
  return '<direction placement="above"><direction-type><octave-shift type="'+type+
    '" size="8"/></direction-type><staff>1</staff></direction>'
}

type Groupe = {temps:number, accord:Case}

// Placer les attaques successives dans des cases distinctes en minimisant le
// décalage total. Un trait rapide ne doit pas devenir un accord au même instant.
function repartir(groupes:Groupe[], shuffle:boolean):Case[] | undefined {
  if (groupes.length>16) return
  const cases:Case[] = Array.from({length:16},()=>[])
  const grilleTemps = shuffle ? [0,.31,.62,.81] : [0,.25,.5,.75]
  // couts[k][i] est le coût minimal pour écrire les k premiers groupes dans i cases.
  const couts:number[][] = [Array(17).fill(0)]
  for (const {temps} of groupes) {
    const avant = couts[couts.length-1]
    const ligne = [Infinity]
    for (let i=0; i<16; i++) {
      const ecart = temps - (Math.floor(i/4)+grilleTemps[i%4])
      ligne.push(Math.min(ligne[i], avant[i]+ecart*ecart))
    }
    couts.push(ligne)
  }
  let fin = 16
  for (let k=groupes.length; k>0; k--) {
    while (couts[k][fin]===couts[k][fin-1]) fin--
    cases[--fin] = groupes[k-1].accord
  }
  return cases
}

// Partition d'affichage uniquement. Ne jamais l'enregistrer à la place du fichier importé.
export function partitionAffichee(m:Morceau):string|undefined {
  if (m.xml) return m.xml
  if (!m.mesures.length || m.mesures.length>500 || m.mesures.some(mesure=>mesure.signature!=='4/4')) return
  const temps = m.jeu.etapes.map(e => {
    const mesure = m.mesures[e.mesure]
    return e.tempsMesure ?? 4*(e.debut-mesure.debut)/(mesure.fin-mesure.debut)
  })
  const decales = temps.filter(t => t%1 >= .56 && t%1 <= .72).length
  const droits = temps.filter(t => Math.abs(t%1-.5)<.06).length
  const shuffle = decales >= Math.max(3,temps.length*.2) && decales > droits*2
  const mesures = m.mesures.map(()=>({droite:[] as Groupe[], gauche:[] as Groupe[]}))
  for (const [p,e] of m.jeu.etapes.entries()) {
    // Une attaque légèrement anticipée peut appartenir au temps fort suivant.
    const index = temps[p]>=3.92 && e.mesure+1<mesures.length ? e.mesure+1 : e.mesure
    const t = temps[p] - (index-e.mesure)*4
    const accord = e.notes.map((note,j)=>({note,id:idMidi(p,j)}))
    for (const main of ['droite','gauche'] as const) {
      const notes = accord.filter(a=>a.note.gauche===(main==='gauche'))
      if (notes.length) mesures[index][main].push({temps:t,accord:notes})
    }
  }
  const lignes = []
  for (const mesure of mesures) {
    const droite = repartir(mesure.droite,shuffle)
    const gauche = repartir(mesure.gauche,shuffle)
    if (!droite || !gauche) return
    lignes.push({droite,gauche})
  }
  const bpm = Math.round(240/(m.mesures[0].fin-m.mesures[0].debut))
  // La grille sert d'indice. Accepter une variante si la basse confirme sa fondamentale.
  const noms:Record<number,string> = {0:'C7',5:'F7',7:'G7'}
  const basses = lignes.map(({gauche})=>gauche.map(c=>Math.min(...c.map(a=>a.note.hauteur))%12))
  const correspondances = basses.filter((b,i)=>noms[b[0]]===grille[i%grille.length])
  const blues = correspondances.length>=Math.max(8,lignes.length*2/3) &&
    new Set(correspondances.map(b=>b[0])).size===3
  const accords = basses.map((b,i)=>{
    const accord = noms[b[0]]
    if (!blues || !accord) return ''
    return accord===grille[i%grille.length] || b.filter(n=>n===b[0]).length>=3 ? accord : ''
  })
  // Réserver le 8va aux passages durablement aigus, sans transposer les notes jouées.
  const aigus = lignes.map(({droite}) => {
    const notes = droite.flat().map(a=>a.note.hauteur)
    return Math.min(...notes)>=77 && Math.max(...notes)>=91
  })
  const octaves = aigus.map((haut,i)=>haut && (aigus[i-1] || aigus[i+1]))
  return partitionPiano(m.nom, shuffle, bpm, 4, lignes.map(({droite,gauche},i)=>{
    const debut = octaves[i] && !octaves[i-1] ? octave('down') : ''
    const fin = octaves[i] && !octaves[i+1] ? octave('stop') : ''
    return {accord:accords[i], droite:debut+portee(droite,1)+fin, gauche:portee(gauche,2)}
  }))
}
