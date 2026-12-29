# Boogie Studio

**Learn patterns. Build your vocabulary. Improvise freely.**

Boogie Studio is an interactive piano learning application designed to develop improvisation skills through the musical building blocks of boogie-woogie and blues.

[**Launch Boogie Studio →**](https://maxdkn.github.io/boogie-studio/)

![Boogie Studio on macOS showing the track library, category filters and playback controls](docs/images/library.png)

## Philosophy

Learning to improvise is much like learning a language. Rather than memorizing entire pieces, musicians build a vocabulary of musical patterns that they can combine, adapt, and reuse freely.

Boogie Studio approaches piano improvisation like building with LEGO bricks. Each musical pattern is an independent building block:

- **Bass lines** — rhythmic and harmonic foundations.
- **Riffs** — recurring patterns that give your playing its character.
- **Licks** — expressive melodic phrases that enrich your improvisation.

By mastering these building blocks individually and combining them creatively, you progressively develop your own musical vocabulary and playing style.

The goal is not to learn a piece, but to learn how to create music.

[Explore eight types of boogie-woogie patterns and the 12-bar blues progression (in French)](docs/BOOGIE.md)

## Features

- **Interactive sheet music** — navigate directly through the score.
- **Learning mode** — the application waits until you play the correct notes before moving forward.
- **MIDI keyboard support** — practice with a digital piano or the on-screen keyboard.
- **Audio playback** — listen to patterns with realistic grand piano samples.
- **Loop-based practice** — place markers to isolate and repeat specific passages.
- **Musical library** — browse patterns organized by category.
- **MIDI and MusicXML imports** — expand the library with your own musical material.

## Practice workflow

1. Choose a musical pattern.
2. Listen to its rhythm and phrasing.
3. Practice it at your own pace using Learning mode.
4. Repeat challenging passages using loop markers.
5. Internalize the pattern and incorporate it into your improvisations.

![Interactive sheet music and piano keyboard with the current notes highlighted during playback](docs/images/practice.png)

## Web and desktop applications

Boogie Studio is available in two versions:

- **Web application** — access the musical library and practice directly from your browser.
- **Desktop application** — practice, import, organize, and publish musical content.

Both versions share the same musical library.

## Musical library and storage

GitHub serves two purposes in this project: hosting the application source code and acting as a centralized storage drive for musical content.

Tracks are stored in the `tracks/` directory and organized by musical category.

The desktop application allows users to import MIDI and MusicXML files, organize them within the library, and publish them directly to GitHub.

When publishing, only musical content files and `grille.json` are pushed to the `main` branch. The web application then provides access to the published library.

This approach keeps musical content centralized, version-controlled, and accessible without requiring a dedicated storage server or database.

## Running locally

Install dependencies:

```sh
npm ci
```

Start the web application:

```sh
npm run dev
```

Start the desktop application:

```sh
npm run tauri dev
```

## Technology stack

| Technology | Purpose |
| --- | --- |
| React & TypeScript | Application interface |
| Darwin UI | UI components |
| Vite | Build tooling |
| Tauri & Rust | Native desktop application |
| Verovio | Interactive music notation |
| MIDI | Musical input and note data |
| Web Audio API | Audio playback |
| GitHub | Source code and musical content storage |

## Contributing

Contributions are welcome, including new musical patterns, features, interface improvements, and bug fixes.

The ambition is to build a rich library of authentic, expressive, and reusable musical patterns for piano improvisation.

Before submitting a pull request, run:

```sh
node --test tests/*.test.mjs
npm run build
```

## Credits

- Some patterns in the library come from [#1 Boogie Woogie Piano Improvisation](https://www.youtube.com/watch?v=TUyK9mXc_kg) by [Boogie Rocks](https://www.youtube.com/@BoogieRocks).
- Piano playback uses the [Salamander Grand Piano samples by Alexander Holm](src/salamander/CREDITS.txt).
- Music notation is rendered using [Verovio](https://www.verovio.org/).
