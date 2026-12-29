import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { basculerMarqueur, parcours, suiteApprentissage } from '../src/lecture.ts'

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
  assert.equal(parcours(jeu, {position:3}, [2]).curseur(.5).position,3)
})

test('Apprentissage avec une note à jouer en B et des étapes à ignorer', () => {
  const prochaine = p => p === 1 ? 2 : p
  assert.equal(suiteApprentissage(2,3,4,[1,3],prochaine),3)
  assert.equal(suiteApprentissage(3,4,4,[1,3],prochaine),2)
  assert.equal(suiteApprentissage(2,4,5,[0,3],prochaine),0)
  assert.equal(suiteApprentissage(3,4,4,[1],prochaine),4)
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
  const node = {connect(){},disconnect(){}}
  globalThis.window = { setTimeout(fn,ms){ if (ms===16) tick=fn } }
  globalThis.AudioContext = class {
    get currentTime(){ return temps }
    createGain(){ return {...node,gain:{setTargetAtTime(){},setValueAtTime(){}}} }
    createDynamicsCompressor(){ return {...node,threshold:{},ratio:{}} }
    decodeAudioData(){ return Promise.resolve({}) }
    createBufferSource(){
      return {...node,playbackRate:{},stop(){},start(date,offset){attaques.push([date,offset])}}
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
})
