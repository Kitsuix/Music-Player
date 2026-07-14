const { app, BrowserWindow, dialog, ipcMain, protocol, shell, net, globalShortcut } = require("electron");
const fs = require("fs/promises");
const path = require("path");
const crypto = require("crypto");
const { pathToFileURL } = require("url");
const mm = require("music-metadata");

const AUDIO_EXTENSIONS = new Set([".mp3", ".wav", ".flac", ".m4a", ".aac", ".ogg"]);
const ART_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp"]);
const ART_NAMES = ["cover", "folder", "album", "front", "artwork"];
const folderArtworkCache = new Map();
const IMPORT_CONCURRENCY = 4;
let mainWindow = null;
let miniWindow = null;
let latestPlaybackState = null;
let miniBounds = null;

async function loadWindowState() {
  try { return JSON.parse(await fs.readFile(path.join(app.getPath("userData"), "window-state.json"), "utf8")); } catch { return {}; }
}

async function saveWindowState() {
  const state={main:mainWindow&&!mainWindow.isDestroyed()?mainWindow.getBounds():null,mini:miniWindow&&!miniWindow.isDestroyed()?miniWindow.getBounds():miniBounds};
  await fs.writeFile(path.join(app.getPath("userData"),"window-state.json"),JSON.stringify(state)).catch(()=>{});
}

protocol.registerSchemesAsPrivileged([
  { scheme: "appmedia", privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } }
]);

function mediaUrlFor(filePath) {
  return pathToFileURL(filePath).toString();
}

function decodeMediaUrl(url) {
  const encoded = new URL(url).pathname.slice(1);
  return Buffer.from(encoded, "base64url").toString("utf8");
}

function stableId(filePath) {
  return crypto.createHash("sha1").update(filePath).digest("hex");
}

function cleanText(value) {
  return String(value || "")
    .replace(/[_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function splitArtists(value) {
  if (Array.isArray(value)) {
    return value.flatMap(splitArtists);
  }
  return cleanText(value)
    .split(/\s*,\s*/)
    .map(cleanText)
    .filter(Boolean);
}

function stripTrackPrefix(value) {
  const text = cleanText(value);
  const match = text.match(/^(\d{1,3})(?:\s*[-_.]\s*|\s+)(.+)$/);
  return {
    trackNumber: match ? Number(match[1]) : null,
    title: match ? cleanText(match[2]) : text
  };
}

function parseArtistAlbumFolder(folderName) {
  const parts = cleanText(folderName).split(/\s+-\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return {
      artist: parts[0],
      album: parts.slice(1).join(" - ")
    };
  }
  return { artist: null, album: cleanText(folderName) };
}

function inferMetadataFromPath(filePath, importContext = {}) {
  const directory = path.dirname(filePath);
  const folderName = path.basename(directory);
  const parentFolderName = path.basename(path.dirname(directory));
  const fileName = path.basename(filePath, path.extname(filePath));
  const fileParts = cleanText(fileName).split(/\s+-\s+/).filter(Boolean);
  const folderParts = parseArtistAlbumFolder(importContext.folderAlbumName || folderName);

  let artist = importContext.folderArtist || folderParts.artist || cleanText(parentFolderName);
  let album = importContext.folderAlbumName || folderParts.album || cleanText(folderName);
  let title = cleanText(fileName);
  let trackNumber = null;

  if (fileParts.length >= 3) {
    artist = fileParts[0];
    album = fileParts[1];
    const parsed = stripTrackPrefix(fileParts.slice(2).join(" - "));
    title = parsed.title;
    trackNumber = parsed.trackNumber;
  } else if (fileParts.length === 2) {
    artist = fileParts[0] || artist;
    const parsed = stripTrackPrefix(fileParts[1]);
    title = parsed.title;
    trackNumber = parsed.trackNumber;
  } else {
    const parsed = stripTrackPrefix(fileName);
    title = parsed.title;
    trackNumber = parsed.trackNumber;
  }

  return { artist, album, title, trackNumber };
}

function formatMimeExtension(format) {
  if (!format) return ".jpg";
  if (format.includes("png")) return ".png";
  if (format.includes("webp")) return ".webp";
  return ".jpg";
}

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function findFolderArtwork(directory) {
  if (folderArtworkCache.has(directory)) return folderArtworkCache.get(directory);
  const entries = await fs.readdir(directory, { withFileTypes: true }).catch(() => []);
  const imageFiles = entries
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .filter((name) => ART_EXTENSIONS.has(path.extname(name).toLowerCase()));

  const preferred = imageFiles.find((name) => ART_NAMES.includes(path.basename(name, path.extname(name)).toLowerCase()));
  const artwork = preferred ? path.join(directory, preferred) : imageFiles.length ? path.join(directory, imageFiles[0]) : null;
  folderArtworkCache.set(directory, artwork);
  return artwork;
}

async function writeEmbeddedArtwork(picture) {
  if (!picture?.data?.length) return null;
  const artworkDir = path.join(app.getPath("userData"), "art-cache");
  await fs.mkdir(artworkDir, { recursive: true });
  const artworkId = crypto.createHash("sha1").update(picture.data).digest("hex");
  const target = path.join(artworkDir, `${artworkId}${formatMimeExtension(picture.format)}`);
  if (!(await fileExists(target))) {
    await fs.writeFile(target, picture.data);
  }
  return target;
}

async function readAudioFile(filePath, importContext = {}) {
  const id = stableId(filePath);
  const directory = path.dirname(filePath);
  const fileName = path.basename(filePath, path.extname(filePath));
  let metadata = null;

  try {
    metadata = await mm.parseFile(filePath, { duration: true });
  } catch {
    metadata = null;
  }

  const common = metadata?.common ?? {};
  const format = metadata?.format ?? {};
  const inferred = inferMetadataFromPath(filePath, importContext);
  const artists = splitArtists(common.artists?.length ? common.artists : common.artist || inferred.artist);
  const albumArtists = splitArtists(common.albumartist || common.artist || common.artists || inferred.artist);
  const embeddedArtwork = common.picture?.[0] ? await writeEmbeddedArtwork(common.picture[0]) : null;
  const folderArtwork = embeddedArtwork ? null : await findFolderArtwork(directory);
  const artworkPath = embeddedArtwork ?? folderArtwork;
  const sidecarBase = path.join(directory, fileName);
  let lyrics = cleanText(Array.isArray(common.lyrics) ? common.lyrics.join("\n") : common.lyrics);
  let lyricsType = lyrics ? "plain" : null;
  let lyricsPath = null;
  for (const extension of [".lrc", ".txt"]) {
    const candidate = `${sidecarBase}${extension}`;
    if (!lyrics && await fileExists(candidate)) {
      lyrics = await fs.readFile(candidate, "utf8").catch(() => "");
      lyricsType = extension === ".lrc" ? "synchronized" : "plain";
      lyricsPath = candidate;
      break;
    }
  }
  const stats = await fs.stat(filePath).catch(() => null);
  const normalized = (value) => cleanText(value).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const replayGainValue = common.replaygain_track_gain;
  const replayGainDb = Number(typeof replayGainValue === "object" ? replayGainValue?.dB : replayGainValue);
  const albumGainValue = common.replaygain_album_gain;
  const albumGainDb = Number(typeof albumGainValue === "object" ? albumGainValue?.dB : albumGainValue);

  return {
    id,
    path: filePath,
    streamUrl: mediaUrlFor(filePath),
    title: cleanText(common.title) || inferred.title || fileName,
    artist: artists.join(", ") || "Unknown Artist",
    artists: artists.length ? artists : ["Unknown Artist"],
    album: cleanText(common.album) || inferred.album || "Unknown Album",
    albumArtist: albumArtists.join(", ") || "Unknown Artist",
    albumArtists: albumArtists.length ? albumArtists : ["Unknown Artist"],
    folderAlbumName: importContext.folderAlbumName || null,
    folderAlbumId: importContext.folderAlbumId || null,
    folderRoot: importContext.folderRoot || null,
    trackNumber: common.track?.no ?? inferred.trackNumber ?? null,
    discNumber: common.disk?.no ?? null,
    year: common.year ?? null,
    genre: common.genre?.[0] ?? null,
    duration: Number.isFinite(format.duration) ? Math.round(format.duration) : 0,
    bitrate: Number.isFinite(format.bitrate) ? Math.round(format.bitrate) : null,
    replayGainDb: Number.isFinite(replayGainDb) ? replayGainDb : null,
    albumGainDb: Number.isFinite(albumGainDb) ? albumGainDb : null,
    artworkPath,
    artworkUrl: artworkPath ? mediaUrlFor(artworkPath) : null,
    dateAdded: new Date().toISOString(),
    availability: "available",
    lyrics,
    lyricsType,
    lyricsPath,
    sourceModifiedAt: stats?.mtimeMs ?? null,
    duplicateKey: `${normalized(cleanText(common.title) || inferred.title)}|${normalized(artists.join(", "))}|${Math.round((format.duration || 0) / 3)}`,
    metadataCompleteness: [common.title, artists.length, common.album, common.genre?.length, common.year, artworkPath].filter(Boolean).length
  };
}

async function scanDirectory(directory, found = []) {
  const entries = await fs.readdir(directory, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await scanDirectory(fullPath, found);
    } else if (entry.isFile() && AUDIO_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      found.push(fullPath);
    }
  }
  return found;
}

async function mapWithConcurrency(values, mapper, concurrency = IMPORT_CONCURRENCY) {
  const results = new Array(values.length);
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < values.length) {
      const index = nextIndex++;
      results[index] = await mapper(values[index]);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, values.length) }, worker));
  return results;
}

async function createWindow() {
  const saved=await loadWindowState();
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 980,
    minHeight: 680,
    backgroundColor: "#050505",
    title: "Local Music Player",
    icon: path.join(__dirname, "../assets/icon.png"),
    frame: false,
    titleBarStyle: "hidden",
    ...(saved.main ?? {}),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  const emitWindowState = () => mainWindow?.webContents.send("window:maximized", mainWindow.isMaximized());
  mainWindow.on("maximize", emitWindowState);
  mainWindow.on("unmaximize", emitWindowState);
  mainWindow.on("close",saveWindowState);

  const distIndex = path.join(__dirname, "../dist/index.html");
  const hasBuiltApp = await fileExists(distIndex);
  const devUrl = process.env.VITE_DEV_SERVER_URL || "http://127.0.0.1:5173";
  if (process.env.NODE_ENV === "production" || (!process.env.VITE_DEV_SERVER_URL && hasBuiltApp)) {
    await mainWindow.loadFile(distIndex);
  } else {
    await mainWindow.loadURL(devUrl);
  }
}

async function createMiniWindow() {
  if (miniWindow && !miniWindow.isDestroyed()) { miniWindow.show(); miniWindow.focus(); return; }
  const saved=await loadWindowState();
  miniWindow = new BrowserWindow({ width:390,height:150,...(saved.mini??{}),minWidth:340,minHeight:130,maxHeight:220,resizable:true,alwaysOnTop:false,frame:false,backgroundColor:"#0d1017",icon:path.join(__dirname,"../assets/icon.png"),webPreferences:{preload:path.join(__dirname,"preload.cjs"),contextIsolation:true,nodeIntegration:false} });
  const distIndex=path.join(__dirname,"../dist/index.html"),hasBuiltApp=await fileExists(distIndex),devUrl=process.env.VITE_DEV_SERVER_URL||"http://127.0.0.1:5173";
  if(process.env.NODE_ENV==="production"||(!process.env.VITE_DEV_SERVER_URL&&hasBuiltApp)) await miniWindow.loadFile(distIndex,{query:{mini:"1"}}); else await miniWindow.loadURL(`${devUrl}?mini=1`);
  miniWindow.webContents.on("did-finish-load",()=>latestPlaybackState&&miniWindow?.webContents.send("mini:state",latestPlaybackState));
  const rememberMini=()=>{if(miniWindow&&!miniWindow.isDestroyed())miniBounds=miniWindow.getBounds();}; miniWindow.on("move",rememberMini);miniWindow.on("resize",rememberMini);
  miniWindow.on("close",saveWindowState);miniWindow.on("closed",()=>{miniWindow=null;});
}

app.whenReady().then(() => {
  protocol.handle("appmedia", (request) => net.fetch(pathToFileURL(decodeMediaUrl(request.url)).toString()));
  const sendMediaCommand = (command) => mainWindow?.webContents.send("media:command", command);
  globalShortcut.register("MediaPlayPause", () => sendMediaCommand("play-pause"));
  globalShortcut.register("MediaNextTrack", () => sendMediaCommand("next"));
  globalShortcut.register("MediaPreviousTrack", () => sendMediaCommand("previous"));

  ipcMain.handle("library:import-files", async () => {
    const result = await dialog.showOpenDialog({
      title: "Import audio files",
      properties: ["openFile", "multiSelections"],
      filters: [{ name: "Audio Files", extensions: Array.from(AUDIO_EXTENSIONS).map((ext) => ext.slice(1)) }]
    });
    if (result.canceled) return [];
    return mapWithConcurrency(result.filePaths, readAudioFile);
  });

  ipcMain.handle("library:import-folder", async () => {
    const result = await dialog.showOpenDialog({
      title: "Import a music folder",
      properties: ["openDirectory"]
    });
    if (result.canceled || !result.filePaths[0]) return [];
    const folderRoot = result.filePaths[0];
    const files = (await scanDirectory(folderRoot)).sort((left, right) => left.localeCompare(right, undefined, { sensitivity: "base" }));
    const folderParts = parseArtistAlbumFolder(path.basename(folderRoot));
    const folderAlbumName = folderParts.album || path.basename(folderRoot);
    const folderAlbumId = stableId(folderRoot);
    return mapWithConcurrency(files, (filePath) => readAudioFile(filePath, { folderAlbumName, folderArtist: folderParts.artist, folderAlbumId, folderRoot }));
  });

  ipcMain.handle("playlist:pick-image", async () => {
    const result = await dialog.showOpenDialog({
      title: "Choose playlist artwork",
      properties: ["openFile"],
      filters: [{ name: "Images", extensions: Array.from(ART_EXTENSIONS).map((ext) => ext.slice(1)) }]
    });
    if (result.canceled || !result.filePaths[0]) return null;
    const imagePath = result.filePaths[0];
    return {
      path: imagePath,
      url: mediaUrlFor(imagePath)
    };
  });

  ipcMain.handle("file:reveal", async (_event, filePath) => {
    if (filePath) shell.showItemInFolder(filePath);
  });

  ipcMain.handle("file:validate-many", async (_event, filePaths) => {
    const unique = [...new Set((filePaths ?? []).filter((value) => typeof value === "string"))];
    const pairs = await mapWithConcurrency(unique, async (filePath) => [filePath, await fileExists(filePath)]);
    return Object.fromEntries(pairs);
  });

  ipcMain.handle("file:locate-audio", async (_event, previousPath) => {
    const result = await dialog.showOpenDialog({
      title: `Locate ${previousPath ? path.basename(previousPath) : "audio file"}`,
      properties: ["openFile"],
      filters: [{ name: "Audio Files", extensions: Array.from(AUDIO_EXTENSIONS).map((ext) => ext.slice(1)) }]
    });
    if (result.canceled || !result.filePaths[0]) return null;
    return readAudioFile(result.filePaths[0]);
  });

  ipcMain.on("media:update", (_event, metadata) => {
    if (mainWindow && metadata?.title) mainWindow.setTitle(`${metadata.title} — Local Music Player`);
  });

  ipcMain.handle("mini:open", async()=>{await createMiniWindow();return true;});
  ipcMain.on("mini:close",()=>miniWindow?.close());
  ipcMain.on("mini:command",(_event,command)=>mainWindow?.webContents.send("mini:command",command));
  ipcMain.on("mini:state",(_event,state)=>{latestPlaybackState=state;miniWindow?.webContents.send("mini:state",state);});
  ipcMain.on("window:always-on-top",(_event,value)=>{mainWindow?.setAlwaysOnTop(Boolean(value));miniWindow?.setAlwaysOnTop(Boolean(value));});

  ipcMain.on("window:minimize", () => mainWindow?.minimize());
  ipcMain.on("window:toggle-maximize", () => mainWindow?.isMaximized() ? mainWindow.unmaximize() : mainWindow?.maximize());
  ipcMain.on("window:close", () => mainWindow?.close());
  ipcMain.handle("window:is-maximized", () => mainWindow?.isMaximized() ?? false);

  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("will-quit", () => globalShortcut.unregisterAll());
