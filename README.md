# Boogie Studio

Boogie Studio permet de travailler des lignes de basse, des riffs et des licks au piano pour les réutiliser en improvisation.

Importe un fichier MIDI ou MusicXML, écoute le passage, puis rejoue-le en suivant la partition interactive. En mode **Apprendre**, la partition attend que tu joues les bonnes notes sur ton piano MIDI ou sur le clavier à l’écran.

## Technologies

- **React, TypeScript et Darwin UI** pour l’interface, **Vite** pour la compilation.
- **Tauri et Rust** pour l’application de bureau.
- **Verovio** pour afficher les partitions MusicXML.
- **MIDI** pour les notes et les nuances de jeu, **Web Audio** pour la lecture avec les [échantillons Salamander Grand Piano d’Alexander Holm](src/salamander/CREDITS.txt).

## Contribuer

Crée un fork du dépôt, clone-le et pars de la branche `main`. Avec Node.js 24 et npm, lance la version web depuis la racine du projet.

```sh
git switch -c ma-contribution origin/main
npm ci
npm run dev
```

Pour la version Mac, installe aussi Rust et les outils de développement Xcode, puis lance `npm run tauri dev` à la place de `npm run dev`.

L’application de bureau classe les imports dans `tracks/` par famille. Sur Mac, clique sur **Publier** et vérifie le récapitulatif avant de confirmer. Seuls les fichiers des morceaux et `grille.json` sont envoyés sur `main`. La version web permet de consulter et travailler les morceaux publiés.

Avant d’ouvrir une pull request vers `main`, vérifie tes modifications.

```sh
node --test tests/*.test.mjs
npm run build
```
