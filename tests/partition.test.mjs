import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DOMParser, XMLSerializer } from '@xmldom/xmldom'
import { createServer } from 'vite'
import grille from '../grille.json' with { type: 'json' }

Object.assign(globalThis, {DOMParser,XMLSerializer})

function tailles(outil) {
  return Array.from({length:outil.getPageCount()},(_,i) =>
    outil.renderToSVG(i+1).split('class="system"').slice(1).map(ligne =>
      ligne.split('class="measure"').length-1))
}

test('Chaque note du catalogue retrouve sa position dans le MusicXML et le MIDI', async () => {
  const vite = await createServer({ optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, watch: null } })
  try {
    const { catalogue } = await vite.ssrLoadModule('/src/apercu.ts')
    const { convertir } = await vite.ssrLoadModule('/src/convertir.ts')
    const { ouvrirMidi } = await vite.ssrLoadModule('/src/midi.ts')
    const { graver, reperes, prechargerVerovio } = await vite.ssrLoadModule('/src/musicxml.ts')
    assert.deepEqual(catalogue(grille).map(e => e.nom),['Shuffle en do'])
    const { formatEcran } = await vite.ssrLoadModule('/src/jeu.ts')
    const { decouper } = await vite.ssrLoadModule('/src/Partition.tsx')
    for (const [i, etude] of catalogue(grille).entries()) {
      const fiche = convertir(etude, 'studio-'+i, 'catalogue')
      const piste = ouvrirMidi(fiche.nom, Buffer.from(fiche.midi, 'base64'), true)
      assert.equal(piste.mesures.length, etude.mesures.length, fiche.nom)
      assert.ok(Math.abs(piste.jeu.duree - 16) < 0.001)
      assert.deepEqual(piste.jeu.etapes.slice(0,8).map(e => e.notes[0].hauteur),[48,48,57,48,55,48,57,55])
      assert.ok(piste.jeu.etapes.every(e => e.notes.length===1 && e.notes[0].gauche))
      const chargement = prechargerVerovio()
      assert.equal(prechargerVerovio(), chargement)
      const { outil, midi } = await graver(fiche.xml)
      assert.equal(prechargerVerovio(), chargement)
      try {
        assert.deepEqual(tailles(outil),[[4,4,4]])
        assert.deepEqual(decouper(piste),[0,32,64,96])
        assert.equal(outil.renderToSVG(1).split('class="measure"').length-1,12)
        const { pages, points } = reperes(outil, piste)
        assert.equal(pages.at(-1), outil.getPageCount(), fiche.nom)
        const lu = ouvrirMidi(fiche.nom, Buffer.from(midi, 'base64'))
        const hauteurs = e => e.notes.map(n => n.hauteur).sort((a,b) => a-b)
        assert.deepEqual(lu.jeu.etapes.map(hauteurs), piste.jeu.etapes.map(hauteurs), fiche.nom)
        piste.jeu.etapes.forEach((e, p) => {
          assert.equal(points[p].length, e.notes.length, fiche.nom+' à la position '+p)
        })
      } finally { outil.destroy() }

      for (const [largeur,hauteur,colonnes,lignes] of [
        [390,650,1,4], [610,520,2,3], [800,210,3,1], [1440,480,4,3],
      ]) {
        const format = formatEcran(largeur,hauteur)
        assert.deepEqual(format,{colonnes,lignes})
        const {outil} = await graver(fiche.xml,false,format)
        try {
          const groupes = tailles(outil)
          assert.deepEqual(groupes.flat(), Array(12/colonnes).fill(colonnes))
          assert.ok(groupes.every(page=>page.length <= lignes))
          assert.equal(groupes[0].length,lignes)
          const {pages,points} = reperes(outil,piste)
          assert.equal(pages.at(-1),groupes.length)
          assert.ok(points.every(notes=>notes.length===1))
          assert.deepEqual(decouper(piste,colonnes),Array.from({length:12/colonnes+1},(_,i)=>i*8*colonnes))
        } finally { outil.destroy() }
      }
      const pdfMobile = await graver(fiche.xml,true,formatEcran(360,650))
      try { assert.deepEqual(tailles(pdfMobile.outil),[[4,4,4]]) }
      finally { pdfMobile.outil.destroy() }

      for (const impression of [false,true]) {
        const basse = await graver(fiche.xml,impression)
        try { assert.deepEqual(tailles(basse.outil),[[4,4,4]]) }
        finally { basse.outil.destroy() }

        const longue = convertir({...etude,mesures:[...etude.mesures,...etude.mesures,...etude.mesures.slice(0,2)]},'suite','json')
        const xml = longue.xml.replace('<measure number="3">','<measure number="3"><print new-page="yes"/>')
          .replace('<measure number="8">','<measure number="8"><print new-system="yes"/>')
        const rendu = await graver(xml,impression)
        try {
          const groupes = tailles(rendu.outil)
          assert.deepEqual(groupes.flat(),[4,4,4,4,4,4,2])
          assert.ok(groupes.every(page => page.length <= (impression ? 5 : 3)))
        } finally { rendu.outil.destroy() }
      }
      const dense = {mesures:Array.from({length:10},(_,i)=>({premiere:i*24})),jeu:{etapes:Array(240)}}
      assert.deepEqual(decouper(dense),[0,96,192,240])
    }
  } finally { await vite.close() }
})

test('Vite prépare Verovio pour le navigateur même si Node ne reconnaît pas try_table', async t => {
  const vite = await createServer({ optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, watch: null } })
  t.after(() => vite.close())
  t.mock.method(WebAssembly, 'validate', () => false)
  const module = await vite.transformRequest('virtual:verovio')
  assert.ok(module?.code.includes('createVerovioModule'))
})

test('Un échec de préchargement permet une nouvelle tentative', async t => {
  const vite = await createServer({ optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, watch: null } })
  t.after(() => vite.close())
  const { prechargerVerovio } = await vite.ssrLoadModule('/src/musicxml.ts')
  const validation = t.mock.method(WebAssembly, 'validate', () => { throw Error('Indisponible') })
  const premier = prechargerVerovio()
  await assert.rejects(premier, /Indisponible/)
  validation.mock.restore()
  const second = prechargerVerovio()
  assert.notEqual(second, premier)
  await second
})

test('Le MIDI seul reprend la gravure de Baseline et garde les attaques du fichier', async t => {
  const vite = await createServer({optimizeDeps:{noDiscovery:true,include:[]},
    server:{middlewareMode:true,hmr:false,watch:null,ws:false}})
  t.after(() => vite.close())
  const { catalogue } = await vite.ssrLoadModule('/src/apercu.ts')
  const { convertir } = await vite.ssrLoadModule('/src/convertir.ts')
  const { ouvrirMidi } = await vite.ssrLoadModule('/src/midi.ts')
  const { partitionAffichee } = await vite.ssrLoadModule('/src/notation.ts')
  const { graver, reperes } = await vite.ssrLoadModule('/src/musicxml.ts')
  const etude = catalogue(grille)[0]
  etude.mesures[9] = {...etude.mesures[8]}
  const fichier = convertir(etude,'test','catalogue')
  const m = ouvrirMidi('Test & gravure', Buffer.from(fichier.midi,'base64'))
  const original = structuredClone(m)
  const xml = partitionAffichee(m)
  assert.deepEqual(m, original)
  assert.equal(partitionAffichee({...m,xml:fichier.xml}),fichier.xml)
  assert.match(xml, /<words>Shuffle<\/words>/)
  assert.equal(xml.match(/<harmony>/g).length,12)
  assert.match(xml.split('<measure number="10">')[1].split('</measure>')[0], /<root-step>G<\/root-step>/)
  assert.equal(xml.match(/<beam number="1">begin/g).length,24)
  for (const impression of [false,true]) {
    const {outil} = await graver(xml,impression)
    try {
      assert.deepEqual(tailles(outil),[[4,4,4]])
      const {pages,points,positions} = reperes(outil,m,true)
      const svg = outil.renderToSVG(1)
      for (const [p,e] of m.jeu.etapes.entries()) {
        assert.equal(pages[p],1)
        const id = points[p][0].id
        assert.ok(svg.includes('id="'+id+'"'))
        assert.deepEqual(positions.get(id),[p])
        assert.equal(outil.getMIDIValuesForElement(id).pitch,e.notes[0].hauteur)
      }
    } finally { outil.destroy() }
  }
})

test('Les attaques proches restent distinctes, les altérations et le 8va sont visibles', async t => {
  const vite = await createServer({optimizeDeps:{noDiscovery:true,include:[]},
    server:{middlewareMode:true,hmr:false,watch:null,ws:false}})
  t.after(() => vite.close())
  const { partitionAffichee } = await vite.ssrLoadModule('/src/notation.ts')
  const { graver, reperes } = await vite.ssrLoadModule('/src/musicxml.ts')
  const mesures = [0,1].map(i=>({signature:'4/4',debut:i*2,fin:i*2+2,premiere:i*2}))
  const etapes = mesures.flatMap((m,mesure)=>[0,.05].map((dt,i)=>({
    debut:m.debut+dt,mesure,notes:[{hauteur:94+i,noires:.2,gauche:false}]
  })))
  const m = {nom:'Test',mesures,jeu:{etapes}}
  const xml = partitionAffichee(m)
  assert.match(xml,/<accidental>flat/)
  assert.match(xml,/<accidental>natural/)
  assert.match(xml,/<octave-shift/)
  assert.doesNotMatch(xml,/<chord|<harmony|Shuffle/)
  const {outil} = await graver(xml)
  try {
    const {points} = reperes(outil,m,true)
    assert.deepEqual(points.map(p=>outil.getMIDIValuesForElement(p[0].id).pitch),[94,95,94,95])
    assert.match(outil.renderToSVG(1),/class="octave"/)
  } finally { outil.destroy() }
  assert.equal(partitionAffichee({...m,jeu:{etapes:Array(17).fill(etapes[0])}}),undefined)
  assert.equal(partitionAffichee({...m,mesures:[{signature:'3/4'}]}),undefined)
})
