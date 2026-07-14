import React, { useEffect, useState } from "react";
import { Minus, Square, Copy, X } from "lucide-react";
import { KitsuneLogo } from "./KitsuneLogo.jsx";

export function TitleBar({ track }) {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => window.musicAPI?.windowControls?.onMaximized(setMaximized), []);
  return (
    <header className="app-titlebar" onDoubleClick={() => window.musicAPI.windowControls.toggleMaximize()}>
      <div className="titlebar-brand"><KitsuneLogo size={25} /><strong>Local Music Player</strong></div>
      <div className="titlebar-track" aria-live="polite">
        {track ? <><strong>{track.title}</strong><span>{track.artist}</span></> : <span>Your music, kept local</span>}
      </div>
      <div className="window-controls" onDoubleClick={(event) => event.stopPropagation()}>
        <button aria-label="Minimize" onClick={() => window.musicAPI.windowControls.minimize()}><Minus size={16} /></button>
        <button aria-label={maximized ? "Restore" : "Maximize"} onClick={() => window.musicAPI.windowControls.toggleMaximize()}>{maximized ? <Copy size={14} /> : <Square size={13} />}</button>
        <button className="window-close" aria-label="Close" onClick={() => window.musicAPI.windowControls.close()}><X size={17} /></button>
      </div>
    </header>
  );
}
