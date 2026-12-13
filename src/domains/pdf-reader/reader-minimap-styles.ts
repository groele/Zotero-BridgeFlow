const HTML_NS = 'http://www.w3.org/1999/xhtml';
export const MINIMAP_STYLE_ID = 'zbf-reader-minimap-style';

export const MINIMAP_CSS = `
.zbf-minimap-rail {
  position: fixed; top: 10px; bottom: 12px; right: 14px; width: 10px; border-radius: 5px;
  background: light-dark(rgba(15,23,42,0.055), rgba(148,163,184,0.1));
  border: 1px solid light-dark(rgba(15,23,42,0.08), rgba(148,163,184,0.16));
  z-index: 2147483630; pointer-events: auto; box-sizing: border-box; overflow: visible;
  user-select: none; transition: opacity 0.16s ease;
}
.zbf-minimap-rail[hidden] { display: none !important; }
.zbf-minimap-heat-layer { position: absolute; inset: 1px; border-radius: 4px; overflow: hidden; pointer-events: none; }
.zbf-minimap-heat { position: absolute; left: 0; right: 0; background: light-dark(#06b6d4, #22d3ee); pointer-events: none; }
.zbf-minimap-viewport {
  position: absolute; left: -2px; right: -2px; border-radius: 4px; pointer-events: none; z-index: 2;
  background: light-dark(rgba(37,99,235,0.14), rgba(96,165,250,0.2));
  border: 1px solid light-dark(rgba(37,99,235,0.45), rgba(147,197,253,0.52));
  box-sizing: border-box; transition: top 0.08s linear, height 0.12s ease;
}
.zbf-minimap-tick {
  position: absolute; left: -1px; right: -1px; height: 4px; min-height: 4px; margin-top: -2px;
  border: 0; padding: 0; border-radius: 2px; cursor: pointer; opacity: 0.92;
  box-shadow: 0 0 0 0.5px light-dark(rgba(15,23,42,0.18), rgba(0,0,0,0.45));
  transition: transform 0.12s ease, opacity 0.12s ease;
}
.zbf-minimap-tick:hover { transform: scaleX(1.45) scaleY(1.35); opacity: 1; z-index: 4; }
.zbf-minimap-tooltip {
  position: fixed; z-index: 2147483635; max-width: 240px; padding: 6px 9px; border-radius: 8px;
  border: 1px solid light-dark(rgba(15,23,42,0.12), rgba(148,163,184,0.26));
  background: var(--material-background,light-dark(#fff,#28292c));
  color: var(--fill-primary,light-dark(#20242a,#ededf0));
  box-shadow: 0 6px 22px light-dark(#00000020,#00000060),0 1px 3px #0001;
  font-family: system-ui, -apple-system, "Microsoft YaHei UI", sans-serif;
  font-size: 11.5px; line-height: 1.42; pointer-events: none; box-sizing: border-box;
}
.zbf-minimap-tip-head { display: flex; align-items: center; gap: 5px; font-weight: 600; margin-bottom: 2px; }
.zbf-minimap-tip-dot { width: 7px; height: 7px; border-radius: 50%; flex: none; }
.zbf-minimap-tip-page { margin-inline-start: auto; color: light-dark(#64748b, #94a3b8); font-size: 10.5px; font-weight: 500; }
.zbf-minimap-tip-body {
  color: light-dark(#475569, #cbd5e1); word-break: break-word;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
`;

export function ensureMinimapStyles(doc: Document): void {
	const head = doc.head || doc.documentElement;
	if (!head) return;
	const existing = doc.getElementById(MINIMAP_STYLE_ID);
	if (existing) {
		if (existing.textContent !== MINIMAP_CSS) existing.textContent = MINIMAP_CSS;
		return;
	}
	const styleEl = doc.createElementNS(HTML_NS, 'style');
	styleEl.id = MINIMAP_STYLE_ID;
	styleEl.textContent = MINIMAP_CSS;
	head.appendChild(styleEl);
}

export function removeMinimapStyles(doc: Document | null): void {
	doc?.getElementById?.(MINIMAP_STYLE_ID)?.remove?.();
}
