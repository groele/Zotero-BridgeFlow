/** Only explicit graphical abstracts. Never promote an OG image, logo or ordinary Fig. 1. */
export type TocSource = 'snapshot' | 'pmc' | 'publisher';
export interface TocResult { source: TocSource; url: string }
export interface TocPaper { id: number; libraryID: number; key: string; doi: string; url: string; snapshots: number[] }

export function normalizeTocDoi(value: string): string {
	const doi = value.trim().replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, '').toLowerCase();
	return /^10\.\d{4,9}\/[a-z0-9._;()\/:+-]{1,180}$/.test(doi) && !doi.includes('..') ? doi : '';
}

export function pmcMatch(json: string, doi: string): string | undefined {
	const records: { doi?: string; pmcid?: string; isOpenAccess?: string }[] = JSON.parse(json).resultList?.result ?? [];
	return records.find(r => r.doi?.toLowerCase() === doi && r.isOpenAccess === 'Y' && /^PMC\d+$/.test(r.pmcid ?? ''))?.pmcid;
}

export function pmcGraphic(xml: string, pmcid: string, doi: string, parser: DOMParser): string | undefined {
	if (!/^PMC\d+$/.test(pmcid) || /<!ENTITY/i.test(xml)) return;
	// Strip external DTD identifiers. Parse only inert XML and restrict the lookup to the main article.
	const tree = parser.parseFromString(xml.replace(/<!DOCTYPE[^>]*>/i, ''), 'application/xml');
	const meta = tree.querySelector('article > front > article-meta');
	if (!meta || tree.querySelector('parsererror')) return;
	const field = (name: string) => meta.querySelector('article-id[pub-id-type="' + name + '"]')?.textContent?.trim();
	if (!doi || field('doi')?.toLowerCase() !== doi || field('pmcid') !== pmcid) return;
	const version = field('pmcid-ver');
	if (!version || !version.startsWith(pmcid + '.') || !/^PMC\d+\.\d+$/.test(version)) return;
	for (const abstract of meta.querySelectorAll('abstract')) {
		if (!/^(toc|graphical|graphical-abstract|visual-abstract)$/i.test(abstract.getAttribute('abstract-type') ?? '')) continue;
		for (const img of abstract.querySelectorAll('graphic, inline-graphic')) {
			const file = img.getAttributeNS('http://www.w3.org/1999/xlink', 'href') || img.getAttribute('href') || '';
			if (/^[a-z0-9_-][a-z0-9_.-]{0,170}\.(?:jpe?g|png|webp)$/i.test(file) && !file.includes('..')) {
				return 'https://pmc-oa-opendata.s3.amazonaws.com/' + version + '/' + file;
			}
		}
	}
}

const publishers = [
	['pubs.rsc.org', 'pubs.rsc.org', 'www.rsc.org'],
	['pubs.acs.org', 'pubs.acs.org', 'acs.figshare.com'],
	['onlinelibrary.wiley.com', 'onlinelibrary.wiley.com', 'chemistry-europe.onlinelibrary.wiley.com', 'advanced.onlinelibrary.wiley.com'],
	['advanced.onlinelibrary.wiley.com', 'advanced.onlinelibrary.wiley.com', 'onlinelibrary.wiley.com'],
	['www.sciencedirect.com', 'www.sciencedirect.com', 'ars.els-cdn.com'],
	['link.springer.com', 'link.springer.com', 'media.springernature.com'],
	['www.nature.com', 'www.nature.com', 'media.springernature.com'],
	['www.mdpi.com', 'www.mdpi.com', 'mdpi-res.com', 'pub.mdpi-res.com'],
];

function secureURL(value: string, base: string, URLClass: typeof URL) {
	try {
		const url = new URLClass(value, base);
		if (url.protocol === 'https:' && !url.username && !url.password && !url.port && url.href.length < 1600) return url;
	} catch { /* Ignore malformed markup. */ }
	return;
}

export function publisherPage(paper: TocPaper, URLClass: typeof URL): string | undefined {
	const doi = normalizeTocDoi(paper.doi);
	if (!doi) return;
	if (/^https:\/\//i.test(paper.url)) {
		const page = secureURL(paper.url, 'https://doi.org/', URLClass);
		if (page && publishers.some(([host]) => host === page.hostname)
			&& /^\/(?:en\/content\/article(?:landing|html)\/|doi\/|science\/article\/|article\/|articles\/|\d{4}-[\dx]{4}\/)/i.test(page.pathname)) {
			return page.origin + page.pathname;
		}
	}
	if (doi.startsWith('10.1021/')) return 'https://pubs.acs.org/doi/' + doi;
	if (doi.startsWith('10.1002/')) return 'https://onlinelibrary.wiley.com/doi/' + doi;
	if (doi.startsWith('10.1007/') || doi.startsWith('10.1186/')) return 'https://link.springer.com/article/' + doi;
	if (doi.startsWith('10.1038/')) return 'https://www.nature.com/articles/' + doi.slice(8);
	return;
}

function attr(tag: string, key: string): string {
	const match = new RegExp('\\s' + key + '\\s*=\\s*(?:"([^"]*)"|\\x27([^\\x27]*)\\x27|([^\\s>]+))', 'i').exec(tag);
	return (match?.[1] || match?.[2] || match?.[3] || '').replace(/&amp;/g, '&').trim();
}

const graphic = /(?:\b(?:graphical|visual)[\s_-]*abstract\b|\btoc[\s_-]*(?:graphic|image|artwork)\b|图文摘要|图形摘要)/i;
export function markedGraphic(html: string, doi: string, page?: string, URLClass?: typeof URL): string | undefined {
	// No live DOM, page resources, script execution, or embedded credentials.
	const clean = html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
	const ids = Array.from(clean.matchAll(/<meta\b[^>]{1,2048}>/gi))
		.filter(([tag]) => /^(citation_doi|dc\.identifier|prism\.doi)$/i.test(attr(tag, 'name')))
		.map(([tag]) => normalizeTocDoi(attr(tag, 'content'))).filter(Boolean);
	if ((page && (!doi || !ids.includes(doi))) || (doi && ids.some(id => id !== doi))) return;
	for (const match of clean.matchAll(/<img\b[^>]*>/gi)) {
		const tag = match[0];
		const label = ['alt', 'title', 'class', 'id'].map(k => attr(tag, k)).join(' ');
		const before = clean.slice(Math.max(0, match.index - 480), match.index);
		const context = before.slice(Math.max(before.lastIndexOf('</figure>'), before.lastIndexOf('<img ')) + 1);
		if (!graphic.test(label) && !/(?:class|id)=["'][^"']*(?:graphical[-_ ]?abstract|visual[-_ ]?abstract|toc[-_ ]?graphic)[^"']*["'][^>]*>\s*(?:<[^>]*>\s*){0,4}$/i.test(context)
			&& !/>\s*(?:Graphical Abstract|Visual Abstract|TOC Graphic|图文摘要)\s*(?:<[^>]*>\s*){1,6}$/i.test(context)) continue;
		if (/logo|favicon|avatar|tracking/i.test(label)) continue;
		for (const key of ['data-src', 'data-original', 'src']) {
			const src = attr(tag, key);
			if (!src) continue;
			if (!page) {
				if (src.length < 5600000 && /^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(src)) return src;
			} else if (URLClass) {
				const url = secureURL(src, page, URLClass);
				const hosts = publishers.find(([host]) => host === new URLClass(page).hostname);
				if (url && hosts?.includes(url.hostname) && !/logo|favicon|avatar|tracking|\.svg/i.test(url.pathname)) return url.href;
			}
		}
	}
}
