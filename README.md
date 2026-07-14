# Local Music Player

A privacy-focused desktop music player built with Electron, React, and Vite. Import audio from your computer, organize it into playlists, and play it without uploading your library to a server.

## Features

- Import individual tracks or scan a local music folder
- Read embedded metadata, album art, lyrics, ReplayGain, and common audio formats
- Create playlists, liked songs, smart playlists, and listening mixes
- Queue, shuffle, repeat, crossfade, normalization, and playback controls
- Search, album views, listening statistics, and library-health checks
- Mini player and media-key support
- Local-only library state; removing a track from the app does not delete the source file

## Privacy

This repository contains source code and app artwork only. It does **not** contain a music library, playlists, listening history, cached album art, local file paths, installers, or other user data.

The running app stores library metadata and settings locally in Electron/Chromium user storage. Imported audio remains in its original location and is not copied into this repository. The included `.gitignore` also blocks common audio formats, local databases, environment files, build output, and packaging output from accidental commits.

## Requirements

- [Node.js](https://nodejs.org/) 18 or newer
- npm (included with Node.js)

## Install and run

```bash
git clone https://github.com/Kitsuix/Music-Player.git
cd Music Player
npm install
npm start
```

`npm start` launches the Vite development server and the Electron desktop app together.

## Other commands

```bash
npm test          # Run the automated tests
npm run build     # Create the production web bundle in dist/
npm run app       # Build and launch the production app locally
npm run package:win  # Create a Windows installer in release/
```

## Supported audio formats

MP3, WAV, FLAC, M4A, AAC, and OGG.

## Project structure

```text
assets/       App icons and branding
electron/     Electron main process and secure preload bridge
scripts/      Asset-generation scripts
src/          React interface and application logic
test/         Node test suite
index.html    Vite entry page
```
