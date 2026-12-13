// Assign once per window, before virtualization. Recycled DOM order must not determine color.
const palettes = new WeakMap<Document, Map<number,number>>();
export function galleryTones(doc:Document, items:readonly { itemID:number }[]) {
	let colors=palettes.get(doc);
	if (!colors) { colors=new Map(); palettes.set(doc,colors); }
	const recent:number[]=[];
	for (const {itemID} of items) {
		let tone=colors.get(itemID);
		if (tone===undefined) {
			tone=((itemID%7)+7)%7;
			while(recent.includes(tone)) tone=(tone+1)%7;
			colors.set(itemID,tone);
		}
		recent.push(tone);
		if(recent.length>5)recent.shift();
	}
	return colors;
}

export const galleryToneCss = `
@media (forced-colors: none) {
	.zbf-gal-grid [data-paper-tone="0"] { --zbf-paper: light-dark(#f0f6ff,#19283e); --zbf-edge: light-dark(#d4e4f8,#314762); }
	.zbf-gal-grid [data-paper-tone="1"] { --zbf-paper: light-dark(#fff6ed,#30251f); --zbf-edge: light-dark(#f1dfcb,#584538); }
	.zbf-gal-grid [data-paper-tone="2"] { --zbf-paper: light-dark(#effaf6,#172e2c); --zbf-edge: light-dark(#cde9df,#30514b); }
	.zbf-gal-grid [data-paper-tone="3"] { --zbf-paper: light-dark(#f6f3ff,#26233b); --zbf-edge: light-dark(#e1daf5,#494365); }
	.zbf-gal-grid [data-paper-tone="4"] { --zbf-paper: light-dark(#f4f9ed,#222e22); --zbf-edge: light-dark(#dce9ce,#40533c); }
	.zbf-gal-grid [data-paper-tone="5"] { --zbf-paper: light-dark(#fff2f5,#32232d); --zbf-edge: light-dark(#f2dbe3,#583e4c); }
	.zbf-gal-grid [data-paper-tone="6"] { --zbf-paper: light-dark(#eef9fc,#172b35); --zbf-edge: light-dark(#cee7ed,#33515c); }
	.zbf-gal-grid .zbf-gal-card[data-paper-tone] { background-color:var(--zbf-paper); }
	.zbf-gal-grid .zbf-gal-card[data-paper-tone]:not(:hover):not([data-selected="true"]) { border-color:var(--zbf-edge); }
	.zbf-gal-grid .zbf-gal-card[data-paper-tone] .zbf-gal-cover { background:color-mix(in srgb,var(--zbf-paper) 52%,light-dark(white,#111827)); border-color:var(--zbf-edge); }
	.zbf-gal-grid .zbf-gal-meta-row { color:light-dark(#52637a,#b3c2d5); }
	.zbf-gal-grid .zbf-gal-cover-fallback { color:light-dark(#5c6d82,#a6b6ca); }
}
@media (forced-colors: active) {
	.zbf-gal-grid .zbf-gal-card[data-selected="true"] { outline:2px solid Highlight; }
}`;
