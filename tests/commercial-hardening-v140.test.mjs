import test from 'node:test';
import assert from 'node:assert/strict';
import { hasReaderPdfEventBus } from '../src/services/host/reader-margin-lifecycle.ts';
import { updatePreferenceDependencies } from '../src/prefs/dependencies.ts';
import { UnifiedPrefService } from '../src/kernel/pref-service.ts';
import { renderPreviewCopyError } from '../src/domains/inspector/csl-preview/csl-preview-dom.ts';

test('hasReaderPdfEventBus detects PDF.js eventBus only when on/off functions exist', () => {
	const baseSurface = {
		reader: {},
		attachmentID: 1,
		isWidenedMarginPdf: false,
		primaryDoc: {},
		viewerContainer: null,
	};
	assert.equal(hasReaderPdfEventBus({ ...baseSurface, primaryWin: {} }), false);
	assert.equal(hasReaderPdfEventBus({ ...baseSurface, primaryWin: { PDFViewerApplication: { eventBus: {} } } }), false);
	assert.equal(
		hasReaderPdfEventBus({
			...baseSurface,
			primaryWin: { PDFViewerApplication: { eventBus: { on() {}, off() {} } } },
		}),
		true,
	);
});

test('updatePreferenceDependencies disables Word controls and shows platform banner on Linux', () => {
	const elements = new Map();
	const makeEl = (id, children = []) => {
		const attrs = new Map();
		return {
			id,
			hidden: false,
			disabled: false,
			setAttribute(k, v) { attrs.set(k, v); },
			getAttribute(k) { return attrs.get(k) ?? null; },
			removeAttribute(k) { attrs.delete(k); },
			querySelectorAll() { return children; },
		};
	};
	const wordBtn = makeEl('zbf-btn-word-resync');
	const wordGroup = makeEl('zbf-group-wordcite', [wordBtn]);
	const wordPerf = makeEl('zbf-group-word-perf', []);
	const banner = makeEl('zbf-word-unsupported-banner');
	elements.set('zbf-group-wordcite', wordGroup);
	elements.set('zbf-group-word-perf', wordPerf);
	elements.set('zbf-word-unsupported-banner', banner);

	const fakeDoc = {
		defaultView: { Zotero: { isWin: false, isMac: false } },
		getElementById(id) { return elements.get(id) ?? null; },
		querySelectorAll() { return []; },
	};
	const prefs = new UnifiedPrefService();
	prefs.set('modules.wordCite.enable', true);
	updatePreferenceDependencies(fakeDoc, prefs);

	assert.equal(banner.hidden, false);
	assert.equal(wordGroup.getAttribute('data-disabled'), 'true');
	assert.equal(wordBtn.disabled, true);
});

test('renderPreviewCopyError uses English text when document locale is en-US', () => {
	const created = [];
	const attrs = new Map();
	const statusEl = {
		className: '',
		textContent: '',
		setAttribute(k, v) { attrs.set(k, v); },
		getAttribute(k) { return attrs.get(k) ?? null; },
	};
	const fakeDoc = {
		documentElement: { lang: 'en-US' },
		createElementNS() { created.push(statusEl); return statusEl; },
	};
	const body = {
		querySelector() { return null; },
		appendChild() {},
	};
	renderPreviewCopyError({ doc: fakeDoc, body });
	assert.equal(created.length, 1);
	assert.equal(statusEl.getAttribute('data-l10n-id'), 'zbf-preview-copy-unavailable');
	assert.equal(/[\u4e00-\u9fff]/.test(statusEl.textContent), false);
});
