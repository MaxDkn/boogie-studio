import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'vite'
import grille from '../grille.json' with { type: 'json' }
import { readTracks } from '../scripts/tracks.ts'

test('Le catalogue web suit les fichiers et les changements de famille sans embarquer les archives', t => {
  const racine = mkdtempSync(join(tmpdir(), 'boogie-'))
  t.after(() => rmSync(racine, { recursive:true, force:true }))
  const fiche = {id:'abc', nom:'Étude', famille:'Riffs', origine:'midi'}
  const son = Buffer.from('MThd-test')
  function creer(famille) {
    const dir = join(racine, famille, 'tude--abc')
    mkdirSync(dir, {recursive:true})
    writeFileSync(join(dir,'metadata.json'),JSON.stringify(fiche))
    writeFileSync(join(dir,'track.mid'), son)
    return dir
  }
  creer('.catalogue-v13')
  creer('.import-123')
  creer('.trash')
  assert.deepEqual(readTracks(racine),[])
  for (const [folder, label] of [['chords', 'Chords'], ['intros-endings', 'Intros & Endings']]) {
    const path = creer(folder)
    assert.equal(readTracks(racine)[0].famille, label)
    rmSync(path, {recursive:true})
  }
  const dir = creer('licks')
  writeFileSync(join(dir,'privé.txt'),'hors catalogue')
  assert.deepEqual(readTracks(racine),[{...fiche, famille:'Licks', midi:son.toString('base64'), xml:undefined}])
  const xml = '<score-partwise/>'
  writeFileSync(join(dir,'score.musicxml'), xml)
  writeFileSync(join(dir,'metadata.json'), JSON.stringify({...fiche,origine:'paire', favorite:true}))
  assert.equal(readTracks(racine)[0].xml,xml)
  assert.equal(readTracks(racine)[0].favorite,true)
  const copie = creer('riffs')
  assert.throws(()=>readTracks(racine),/double/)
  rmSync(copie,{recursive:true})
  rmSync(join(dir,'track.mid'))
  assert.throws(()=>readTracks(racine),/incomplet/)
  symlinkSync(join(dir,'privé.txt'),join(dir,'track.mid'))
  assert.throws(()=>readTracks(racine),/Fichier attendu/)
})

test('La basse intégrée peut changer de titre sans dupliquer sa partition', t => {
  const root = mkdtempSync(join(tmpdir(), 'boogie-bass-'))
  t.after(() => rmSync(root, { recursive:true, force:true }))
  const dir = join(root,'bass','bass-in-c--studio-basse')
  mkdirSync(dir, {recursive:true})
  const bass = {id:'studio-basse',nom:'Bass in C',famille:'Basses',origine:'catalogue',favorite:true}
  writeFileSync(join(dir,'metadata.json'), JSON.stringify(bass))
  assert.deepEqual(readTracks(root), [{...bass,midi:''}])
})

test('Le navigateur reste en lecture seule et Tauri reçoit le MIDI à enregistrer', async t => {
  const vite = await createServer({optimizeDeps:{noDiscovery:true,include:[]},
    server:{middlewareMode:true,ws:false,hmr:false,watch:null}})
  t.after(async () => {
    delete globalThis.isTauri
    delete globalThis.window
    delete globalThis.localStorage
    await vite.close()
  })
  const { initialiser, ajouter } = await vite.ssrLoadModule('/src/collection.ts')
  const web = await initialiser(grille)
  assert.equal(web.dansProjet,false)
  assert.equal(web.alerte,'')
  const { catalogue } = await vite.ssrLoadModule('/src/apercu.ts')
  const { convertir } = await vite.ssrLoadModule('/src/convertir.ts')
  const bass = convertir(catalogue(grille)[0],'studio-basse','catalogue')
  const midi = bass.midi
  const published = readTracks('tracks').find(f=>f.id===bass.id)
  const displayed = web.etudes.find(f=>f.id===bass.id)
  assert.equal(displayed?.nom,published?.nom)
  assert.equal(displayed?.favorite,published?.favorite)
  const { setFavorite } = await vite.ssrLoadModule('/src/stockage.ts')
  await assert.rejects(setFavorite(bass,true), /lecture seule/)
  const fichier = new File([Buffer.from(midi,'base64')],'[Riffs] Test Import.mid')
  await assert.rejects(ajouter([fichier],[]), /application de bureau/)

  const enregistres = [], changes = []
  globalThis.isTauri = true
  globalThis.window = {__TAURI_INTERNALS__:{invoke:async (cmd,args) => {
    if (cmd==='lire_collection') return [enregistres,[],true]
    if (cmd==='set_favorite') return changes.push(args)
    assert.equal(cmd,'classer')
    enregistres.push(...args.fiches)
  }}}
  await ajouter([fichier],[])
  assert.equal(enregistres.length,1)
  assert.equal(enregistres[0].midi,midi)
  const local = new Map([['boogie.favoriteIds',JSON.stringify([enregistres[0].id,bass.id])]])
  globalThis.localStorage = { getItem:k=>local.get(k), removeItem:k=>local.delete(k) }
  const mac = await initialiser(grille)
  assert.equal(mac.etudes.length,0)
  assert.equal(mac.imports[0].favorite,true)
  assert.equal(local.size,0)
  assert.deepEqual(changes,[{id:enregistres[0].id,previous:'Test Import',favorite:true}])
  assert.equal(mac.dansProjet,true)
  assert.equal(mac.imports[0].nom,'Test Import')
  assert.equal(mac.imports[0].famille,'Riffs')
  enregistres.push({...bass,nom:'New Title',favorite:true})
  const updated = await initialiser(grille)
  assert.equal(updated.etudes[0].nom,'New Title')
  assert.equal(updated.etudes[0].favorite,true)
  assert.equal(changes.length,1)
  assert.equal(updated.etudes[0].midi,midi)
  assert.equal(updated.imports.length,1)
})
