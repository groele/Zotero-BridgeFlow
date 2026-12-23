import type { Evidence } from '../store/research-data.ts';

const scales: Record<string, [string, number]> = {
	eV: ['energy', 0], meV: ['energy', -3], 'μeV': ['energy', -6], keV: ['energy', 3],
	m: ['length', 0], mm: ['length', -3], 'μm': ['length', -6], nm: ['length', -9], pm: ['length', -12],
	s: ['time', 0], ms: ['time', -3], 'μs': ['time', -6], ns: ['time', -9], ps: ['time', -12], fs: ['time', -15],
	W: ['power', 0], mW: ['power', -3], 'μW': ['power', -6], nW: ['power', -9],
	V: ['voltage', 0], mV: ['voltage', -3], 'μV': ['voltage', -6],
	K: ['temperature', 0], T: ['field', 0], mT: ['field', -3],
	Hz: ['frequency', 0], kHz: ['frequency', 3], MHz: ['frequency', 6], GHz: ['frequency', 9], THz: ['frequency', 12],
};

const quantity = /(?<![\w.,+\-−–±≳≲<>≤≥])([+\-−]?)(\d+(?:\.\d+)?|\.\d+)(?:[eE]([+\-]?\d+))?\s*([a-zA-Zµμ]+)(?![\wµμ⁻⁰¹²³⁴⁵⁶⁷⁸⁹]|\s*[·\/^])/gu;

function* measurements(text: string) {
	for (const hit of text.matchAll(quantity)) {
		const unit = hit[4].replace('µ', 'μ');
		if (!Object.hasOwn(scales, unit)) continue;
		const [dimension, power] = scales[unit];
		const exponent = Number(hit[3] || 0);
		if (Math.abs(exponent) > 300) continue;
		const prior = text.slice(Math.max(0, hit.index - 12), hit.index).trimEnd();
		if (/(?:[±<>≤≥]|[\d.] *[-–−])$/u.test(prior)) continue;
		// Compare decimal digits and powers directly; never round two experimental values into a match.
		const [whole, fraction = ''] = hit[2].split('.');
		const raw = (whole + fraction).replace(/^0+/, '');
		const digits = raw.replace(/0+$/, '');
		const order = exponent + power - fraction.length + raw.length - digits.length;
		const value = digits ? (hit[1] && hit[1] !== '+' ? '-' : '') + digits + 'e' + order : '0';
		yield { key: dimension + ':' + value, start: hit.index, end: hit.index + hit[0].length };
	}
}

function words(text: string) {
	return text.normalize('NFKC').toLowerCase();
}

export function evidenceFilter(query: string, useUnits: boolean): (row: Evidence) => boolean {
	const text = query.trim();
	const literal = (row: Evidence) => Object.values(row).join(' ').toLowerCase().includes(text.toLowerCase());
	if (!useUnits || !text) return literal;
	const hits = [...measurements(text)];
	if (hits.length !== 1) return literal;
	const target = hits[0];
	const terms = words(text.slice(0, target.start) + ' ' + text.slice(target.end)).split(/\s+/).filter(Boolean);
	return (row) => {
		const haystack = words(Object.values(row).join(' '));
		if (!terms.every(term => haystack.includes(term))) return false;
		for (const source of [row.value + ' ' + row.unit, row.excerpt]) {
			for (const found of measurements(source)) if (found.key === target.key) return true;
		}
		return false;
	};
}
