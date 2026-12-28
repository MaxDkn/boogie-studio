# Boogie Studio

En local, avec Node.js, npm, Rust et les outils de développement Xcode sur Mac.

```sh
npm ci
npm run tauri dev
```

## Version web

Sur `dev`, GitHub Actions exécute les tests et compile la version web sans la publier.
Sur `main`, après ces vérifications, seul le contenu de `dist/` est publié sur GitHub Pages.
Les morceaux importés dans le navigateur restent dans son stockage local.

Pour la première publication, sélectionne **Settings → Pages → Build and deployment → Source → GitHub Actions** dans le dépôt GitHub. Depuis une branche `dev` à jour, crée ensuite la branche de publication avec `git push origin dev:main`. Pour les versions suivantes, fusionne `dev` dans `main`.

Pour tester le même chemin en local, lance ces commandes et ouvre [la prévisualisation](http://localhost:4173/boogie-studio/).

```sh
npm run build -- --base=/boogie-studio/
npx vite preview --base=/boogie-studio/
```

## Bibliothèque

L’application Mac s’ouvre dans une fenêtre maximisée et redimensionnable. Le seul morceau fourni est **Shuffle en do**, la ligne de basse de 12 mesures à 180 BPM. Les imports MIDI conservent leur tempo. À la migration, les anciens morceaux fournis sont archivés sur Mac dans `Morceaux/.catalogue-v13`. Les imports personnels restent dans leurs familles.

Les partitions affichent quatre mesures par ligne à l’écran et en PDF. Une dernière ligne incomplète garde les mesures restantes. Le fichier importé reste intact.

Fais un clic droit sur une ligne, ou utilise Maj + F10 sur un bouton de la ligne, pour gérer les favoris ou exporter la partition complète en PDF. Sur Mac, le fichier est créé dans Téléchargements et reçoit un numéro si son nom est déjà pris. Dans le navigateur, le téléchargement suit tes réglages. Le PDF A4 reprend la partition MusicXML ou la notation simplifiée du MIDI seul, sous forme d’images haute résolution.

## Importer

1. Pour un MP3, clique sur **Importer → Copier le prompt** et colle-le avec ton enregistrement dans un assistant qui sait analyser le son et créer des fichiers. Boogie Studio n’envoie rien à cet assistant.
2. Sélectionne les fichiers obtenus, par exemple `[Mixtes] Boogie du soir.mid` et `[Mixtes] Boogie du soir.musicxml`. Tu peux aussi importer directement tes propres fichiers, ensemble ou en deux fois. Donne le même nom aux deux fichiers et un titre différent à chaque morceau.
3. Le préfixe entre crochets indique la famille et disparaît du titre affiché. Les familles sont Basses, Accords, Riffs, Licks, Turnarounds et Mixtes. Utilise Mixtes pour un passage qui enchaîne plusieurs types de phrases. En l’absence de préfixe, le classement est estimé à partir du titre, puis des notes. Vérifie-le en particulier pour les fins de grille.
4. Dans **Mes imports**, sélectionne le morceau pour corriger sa famille dans le lecteur en bas de la fenêtre. Un deuxième fichier ajouté plus tard conserve le classement du premier. Clique sur le titre pour travailler la partition.

Le **MusicXML** fournit les portées. Le **MIDI** conserve les attaques, le tempo et les nuances de jeu. Un fichier MusicXML seul produit un MIDI de lecture, que tu peux ensuite remplacer en important ton interprétation. Un MIDI seul s’affiche en notation simplifiée jusqu’à l’ajout de la partition.

Dans la bibliothèque, le triangle de la ligne ou le bouton du lecteur lance le morceau entier. Le compteur affiche le temps écoulé et la durée totale. Clique à nouveau pour arrêter.

**Écouter** suit le tempo du morceau. **Apprendre** attend tes notes sur le piano MIDI ou le clavier à l’écran. Les imports MIDI et MusicXML font travailler les deux portées. Les études intégrées ciblent une partie. Clique sur une note pour démarrer à cet endroit.

## Retrouver les fichiers

Dans Tauri sur Mac, clique sur le dossier de la bibliothèque pour ouvrir `~/Library/Application Support/fr.maxdkn.boogiestudio/Morceaux` dans le Finder. Chaque famille contient un sous-dossier par morceau avec `interpretation.mid`, `partition.musicxml` si disponible et `infos.json`. Les fichiers d’origine restent intacts. Pour sauvegarder la bibliothèque, copie le dossier Morceaux entier.

Au premier lancement, l’application crée les deux fichiers pour chaque étude intégrée. Elle reprend aussi les imports de l’ancien stockage local accessible dans le même environnement. Les exercices JSON restent importables. La prévisualisation web (`npm run dev`) utilise une bibliothèque IndexedDB distincte par origine.

## Fonctionnement et limites

- `src/collection.ts` associe les fichiers et valide les lots avant enregistrement. `src/stockage.ts` et `src-tauri/src/collection.rs` assurent le stockage.
- `src/musicxml.ts` et `src/PartitionXml.tsx` utilisent Verovio pour les fichiers MusicXML par parties (score-partwise) en UTF-8, .musicxml, .xml ou .mxl, jusqu’à 12 Mo décompressés. Les archives sont décompressées à l’import. Le suivi rapproche les notes par hauteur et par ordre. Des arrangements différents peuvent décaler le curseur.
- `src/midi.ts` lit les MIDI 0 et 1 à division musicale, jusqu’à 3 Mo. Les attaques espacées de 26 ms au maximum peuvent former un accord à l’écran sans modifier leur date de lecture. Toutes les pistes mélodiques sont jouées au piano, sur 88 touches. Le canal 10 est ignoré. La pédale forte fonctionne en tout ou rien. Le volume et l’expression sont lus à l’attaque.
- `src/piano.ts` utilise les échantillons locaux avec trois niveaux de frappe. La résonance est limitée par leur durée.

## Vérifier

Avec Node 22.18 ou plus récent, lance les tests du lecteur et les vérifications de l’application.

```sh
node --test tests/*.test.mjs
npm run build
cargo test --manifest-path src-tauri/Cargo.toml
```

## Crédits

Salamander Grand Piano v3 d’Alexander Holm, CC BY 3.0. Les échantillons ont été recadrés, normalisés et convertis en MP3 mono. Voir [les sources et les licences](src/salamander/CREDITS.txt).

Gravure par [Verovio 6.5.0](https://github.com/rism-digital/verovio), LGPL-3.0. Décompression par fflate et nettoyage des SVG par DOMPurify. Les versions utilisées figurent dans `package-lock.json`.
