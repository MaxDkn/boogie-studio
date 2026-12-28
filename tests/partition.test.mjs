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
