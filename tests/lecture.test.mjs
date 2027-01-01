import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { basculerMarqueur, exercice, parcours, suiteApprentissage } from '../src/lecture.ts'

const jeu = {
  duree: 2,
  etapes: [0, .5, 1, 1.5].map((debut,i) => ({
    debut, mesure: i,
    notes: [{ hauteur: 48+i*3, debut, fin:debut+.45, relache:debut+.4, velocite:85 }]
  })),
}

test('Deux repères au maximum, triés et retirés au même endroit', () => {
  const b = basculerMarqueur([], 3)
  const ab = basculerMarqueur(b, 1)
  assert.deepEqual(ab, [1,3])
  assert.deepEqual(basculerMarqueur(ab,1), [3])
  assert.deepEqual(basculerMarqueur(ab,3), [1])
  assert.deepEqual(basculerMarqueur(b,3), [])
})

test('Un troisième clic droit déplace le repère le plus proche dans la partition', () => {
  const boucle = [4,10]
  assert.deepEqual(basculerMarqueur(boucle,2), [2,10])
  assert.deepEqual(basculerMarqueur(boucle,6), [6,10])
  assert.deepEqual(basculerMarqueur(boucle,7), [4,7])
  assert.deepEqual(basculerMarqueur(boucle,8), [4,8])
  assert.deepEqual(basculerMarqueur(boucle,12), [4,12])
  assert.deepEqual(boucle, [4,10])
})

test('La pause conserve la fraction de seconde et un saut remplace la position', () => {
  const pause = parcours(jeu, {position:1}, []).curseur(.75)
  assert.deepEqual(pause, {position:2, temps:1.25})
  assert.deepEqual(parcours(jeu,pause,[]).curseur(.25), {position:3, temps:1.5})
  assert.deepEqual(parcours(jeu,{position:1},[2]).curseur(0), {position:1, temps:.5})
})

test('Écoute de A à B inclus, reprise au milieu et boucle en fin de morceau', () => {
  const trajet = parcours(jeu, {position:2, temps:1.25}, [1,2])
  assert.deepEqual([0,.25,.75,1.25,10.25].map(t=>trajet.curseur(t).position),[2,1,2,1,1])
  assert.equal(parcours(jeu, {position:3}, [2,3]).curseur(.5).position,2)
})

test('Sans deux marqueurs, la lecture revient à zéro et continue après chaque tour', () => {
  for (const points of [[],[2]]) {
    const trajet = parcours(jeu, {position:3,temps:1.75}, points)
    assert.deepEqual(trajet.curseur(.25), {position:0,temps:0})
    assert.deepEqual(trajet.curseur(2.75), {position:1,temps:.5})
    const pause = trajet.curseur(4.5)
    assert.deepEqual(pause,{position:0,temps:.25})
    assert.deepEqual(parcours(jeu,pause,points).curseur(.25), {position:1,temps:.5})
  }
})

test('Apprentissage avec une note à jouer en B et des étapes à ignorer', () => {
  const prochaine = p => p === 1 ? 2 : p
  assert.equal(suiteApprentissage(2,3,4,[1,3],prochaine),3)
  assert.equal(suiteApprentissage(3,4,4,[1,3],prochaine),2)
  assert.equal(suiteApprentissage(2,4,5,[0,3],prochaine),0)
  assert.equal(suiteApprentissage(3,4,4,[1],prochaine),0)
})

test('Web Audio reprend un son tenu et programme le tour suivant sans note après B', async t => {
  const vite = await createServer({optimizeDeps:{noDiscovery:true,include:[]},
    server:{middlewareMode:true,ws:false,hmr:false,watch:null}})
  t.after(async () => {
    delete globalThis.AudioContext
    delete globalThis.window
    await vite.close()
  })
  const { ecouter } = await vite.ssrLoadModule('/src/piano.ts')
  const attaques = [], positions = []
  let temps = 0, tick
  const routage = []
  const node = {connect(sortie){this.sortie = sortie},disconnect(){}}
  globalThis.window = { setTimeout(fn,ms){ if (ms===16) tick=fn } }
  globalThis.AudioContext = class {
    get currentTime(){ return temps }
    createGain(){ return {...node,gain:{value:1,setTargetAtTime(v){this.value=v},setValueAtTime(){}}} }
    createDynamicsCompressor(){ return {...node,threshold:{},ratio:{}} }
    decodeAudioData(){ return Promise.resolve({}) }
    createBufferSource(){
      return {...node,playbackRate:{},stop(){},start(date,offset){attaques.push([date,offset]); routage.push(this.sortie.sortie)}}
    }
  }
  const lecture = ecouter({jeu}, (p,touches)=>positions.push([p,touches.length]), assert.fail,
    {depart:{position:2,temps:1.25},marqueurs:[1,2],erreur:assert.fail})
  await new Promise(resolve=>setImmediate(resolve))
  for (let i=1;i<=27;i++) { temps=i/20; tick() }
  assert.deepEqual(positions,[[2,1],[2,0],[1,1],[1,0],[2,1],[2,0],[1,1]])
  assert.deepEqual(attaques.map(([d])=>Math.round(d*1000)),[25,275,775,1275])
  assert.equal(attaques[0][1],.25)
  lecture.fermer()
  temps=2
  tick()
  assert.equal(attaques.length,4)

  // Départ à la dernière note, puis deux tours complets sans relancer le lecteur.
  attaques.length = 0
  positions.length = 0
  const entier = ecouter({jeu}, p=>positions.push(p), assert.fail,
    {depart:{position:3},erreur:assert.fail})
  await new Promise(resolve=>setImmediate(resolve))
  for (let i=1;i<=91;i++) { temps=2+i/20; tick() }
  assert.deepEqual(attaques.map(([d])=>Math.round(d*1000)),
    [2025,2525,3025,3525,4025,4525,5025,5525,6025,6525])
  assert.deepEqual(positions.filter((p,i)=>p!==positions[i-1]),[3,0,1,2,3,0,1,2,3,0])
  assert.equal(entier.curseur().position,0)
  entier.fermer()

  // Un changement de main agit sur les sons en cours, sans relancer le morceau.
  const accord = {jeu:{...jeu,etapes:jeu.etapes.map(e => ({...e,notes:[
    {...e.notes[0],gauche:true}, {...e.notes[0],gauche:false,hauteur:72},
  ]}))}}
  routage.length = 0
  const duo = ecouter(accord, ()=>{}, assert.fail, {depart:{position:0},erreur:assert.fail})
  duo.reglerMains(true)
  await new Promise(resolve=>setImmediate(resolve))
  const [basse,melodie] = routage
  assert.equal(basse.sortie,melodie)
  assert.deepEqual([basse.gain.value,melodie.gain.value],[0,1])
  temps += .6
  tick()
  const avant = duo.curseur()
  assert.equal(avant.position,1)
  duo.reglerMains(false)
  assert.deepEqual([basse.gain.value,melodie.gain.value],[1,1])
  duo.reglerMains(true)
  assert.deepEqual([basse.gain.value,melodie.gain.value],[0,1])
  assert.deepEqual(duo.curseur(),avant)
  duo.fermer()

  // Un aperçu, même repris en cours de morceau, ne programme jamais le tour suivant.
  for (const [depart, nombre, duree] of [[{position:0},4,2],[{position:2,temps:1.25},2,.75]]) {
    attaques.length = 0
    let fins = 0
    const extrait = ecouter({jeu}, ()=>{}, ()=>fins++, {depart, boucler:false, erreur:assert.fail})
    await new Promise(resolve=>setImmediate(resolve))
    const origine = temps
    for (let i=1;i<=duree*20;i++) { temps=origine+i/20; tick() }
    assert.equal(fins,0)
    assert.equal(attaques.length,nombre)
    temps += .05
    tick()
    assert.equal(fins,1)
    assert.equal(attaques.length,nombre)
    extrait.fermer()
  }
})

test('Dès l’ouverture et en pause, seule une bonne note déplace la reprise', () => {
  const { debut, pause, valider } = exercice({ jeu, origine:'midi' })
  assert.equal(valider(debut, 47, []), debut)
  assert.equal(valider(debut, 48, []).position, 1)
  const lecture = { ...debut, mode:'ecoute' }
  assert.equal(valider(lecture, 48, []), lecture)
  const arret = pause({position:1, temps:.7})
  assert.equal(valider(arret, 48, []), arret)
  assert.equal(parcours(jeu, arret.depart, []).debut, .7)
  const suite = valider(arret, 51, [])
  assert.equal(suite.position, 2)
  assert.equal(parcours(jeu, suite.depart, []).debut, 1)
  assert.deepEqual(valider(suite, 54, [1,2]).depart, {position:1})
  const fin = valider(pause({position:3}), 57, [])
  assert.equal(fin.mode, 'pause')
  assert.deepEqual(fin.depart, {position:0})
  assert.deepEqual(fin.jouees, [])
  assert.equal(valider(fin, 48, []).position, 1)
})

test('Un accord attend toutes ses notes et la pratique saute les silences', () => {
  const etapes = [[],[48,60],[],[62]].map(notes => ({notes:notes.map(hauteur => ({hauteur}))}))
  const { debut, pause, valider } = exercice({ jeu:{etapes}, origine:'paire' })
  assert.equal(debut.position, 1)
  const main = valider(debut, 60, [])
  assert.deepEqual(main.jouees, [60])
  assert.equal(valider(main, 60, []), main)
  assert.equal(valider(main, 48, []).position, 3)
  const silence = pause({position:2, temps:1.2})
  assert.equal(silence.position, 3)
  assert.equal(silence.depart.temps, 1.2)
  assert.equal(valider(silence,62,[]).position,1)
})

test('Web MIDI est facultatif, branche les nouveaux pianos et ferme les entrées en quittant', async t => {
  const vite = await createServer({optimizeDeps:{noDiscovery:true,include:[]},
    server:{middlewareMode:true,ws:false,hmr:false,watch:null}})
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const navigateur = {}
  Object.defineProperty(globalThis, 'navigator', {value:navigateur, configurable:true})
  t.after(async () => {
    if (original) Object.defineProperty(globalThis, 'navigator', original)
    else delete globalThis.navigator
    await vite.close()
  })
  const { connecter } = await vite.ssrLoadModule('/src/piano.ts')
  const attentes = () => new Promise(resolve => setImmediate(resolve))
  connecter(assert.fail)()
  navigateur.requestMIDIAccess = async () => { throw Error('Refus') }
  const refus = connecter(assert.fail)
  await attentes()
  refus()

  const midi = Object.assign(new EventTarget(), {inputs:new Map()})
  navigateur.requestMIDIAccess = async () => midi
  const notes = []
  const fermer = connecter((n,bas) => notes.push([n,bas]))
  await attentes()
  let ferme = false
  const piano = Object.assign(new EventTarget(), {close:async () => { ferme = true }})
  midi.inputs.set('piano', piano)
  midi.dispatchEvent(new Event('statechange'))
  midi.dispatchEvent(new Event('statechange'))
  const jouer = data => piano.dispatchEvent(Object.assign(new Event('midimessage'), {data}))
  jouer([0x90, 48, 90])
  jouer([0x90, 48, 0])
  jouer([0xb0, 64, 127])
  jouer([0x80, 48, 80])
  jouer([0x91, 48, 80])
  fermer()
  jouer([0x91, 51, 80])
  assert.deepEqual(notes, [[48,true],[48,false],[48,false],[48,true]])
  assert.ok(ferme)
})

test('La main droite seule ignore les basses, attend les accords et respecte les boucles', () => {
  const etapes = [[48],[48,60,64],[55],[62],[48,65]].map(notes => ({
    notes: notes.map(hauteur => ({hauteur, gauche:hauteur < 60}))
  }))
  const morceau = {jeu:{etapes}, origine:'paire', famille:'Mixtes'}
  const { debut, valider, pause } = exercice(morceau, true)
  assert.equal(debut.position, 1)
  assert.equal(valider(debut,48,[]),debut)
  const clavier = (etat, n, boucle=[]) => valider(etat, n, boucle)
  assert.equal(clavier(debut, 61), debut)
  const accord = clavier(debut, 60)
  assert.equal(accord.position, 1)
  assert.deepEqual(accord.jouees, [60])
  assert.equal(clavier(accord, 60), accord)
  const suite = clavier(accord, 64)
  assert.equal(suite.position, 3)
  assert.equal(clavier(suite, 62, [1,3]).position, 1)
  assert.equal(clavier(suite, 62).position, 4)
  assert.equal(clavier(pause({position:4}), 65).position, 1)
  const ensemble = exercice(morceau)
  const deuxMains = ensemble.valider(ensemble.valider(ensemble.pause({position:1}), 60, []), 64, [])
  assert.equal(deuxMains.position, 1)
  assert.equal(ensemble.valider(deuxMains, 48, []).position, 2)
  assert.equal(ensemble.valider(ensemble.debut, 48, []).position, 1)
  const croisement = exercice({origine:'midi',jeu:{etapes:[
    {notes:[{hauteur:62,gauche:true}]}, {notes:[{hauteur:72,gauche:false}]}
  ]}})
  assert.equal(croisement.valider(croisement.debut,62,[]).position,1)
})

test('Un passage limité à la basse ne laisse pas le clavier sortir de la boucle', () => {
  const etapes = [60,48,55,64].map(hauteur => ({notes:[{hauteur,gauche:hauteur < 60}]}))
  const morceau = {jeu:{etapes}, origine:'paire', famille:'Mixtes'}
  const { pause, valider } = exercice(morceau,true)
  const etat = pause({position:1},[1,2])
  assert.equal(etat.position,1)
  for (const note of [64,60,48]) assert.equal(valider(etat,note,[1,2]),etat)
  assert.equal(exercice(morceau).valider(etat,48,[1,2]).position,2)
})

test('Le changement de main conserve le point de reprise et utilise la portée même sous le do central', () => {
  const etapes = [{notes:[{hauteur:62,gauche:true}]},{notes:[{hauteur:55,gauche:false}]},
    {notes:[{hauteur:48,gauche:true},{hauteur:60,gauche:false}]}]
  const morceau = {jeu:{etapes}, origine:'catalogue'}
  const droite = exercice(morceau,true)
  const ensemble = exercice(morceau)
  const depart = {position:0,temps:0.12}
  const etat = droite.pause(depart)
  assert.equal(etat.position,1)
  assert.equal(ensemble.pause(etat.depart).position,0)
  assert.deepEqual(etat.depart,depart)
  assert.equal(droite.valider(etat,55,[]).position,2)
  assert.equal(ensemble.attendues(2).length,2)
  assert.equal(droite.attendues(2).length,1)
  assert.equal(exercice({jeu:{etapes:etapes.slice(0,1)}},true).disponible,false)
})

test('Un accord exige des touches enfoncées ensemble, y compris en main droite seule', () => {
  const etapes = [[48,60,64],[62]].map(notes => ({
    notes:notes.map(hauteur => ({hauteur,gauche:hauteur<60}))
  }))
  const morceau = {jeu:{etapes},origine:'paire'}
  const {debut,valider} = exercice(morceau,true)
  const attaque = valider(debut,60,[],true,0)
  const levee = valider(attaque,60,[],false,30)
  assert.deepEqual(levee.jouees,[])
  const seule = valider(levee,64,[],true,45)
  assert.equal(seule.position,0)
  assert.equal(valider(seule,60,[],true,105).position,1)
  const tard = valider(attaque,64,[],true,250)
  assert.equal(tard.position,0)
  assert.deepEqual(tard.jouees,[64])
  const duo = exercice(morceau)
  const jouer = (e,n,t) => duo.valider(e,n,[],true,t)
  const debutAccord = jouer(jouer(duo.debut,48,0),60,70)
  assert.equal(jouer(debutAccord,64,140).position,0)
  assert.equal(jouer(debutAccord,64,100).position,1)
  assert.equal(duo.valider(jouer(debutAccord,64,100),64,[],false,110).position,1)
})
