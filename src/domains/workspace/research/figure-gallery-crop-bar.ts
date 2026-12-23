import { tLocale } from '../../../kernel/locale.ts';
import { createGalleryIcon } from './figure-gallery-icons.ts';
import type { CropAspectPreset, CropHandle } from './figure-gallery-crop-math.ts';

const HTML_NS = 'http://www.w3.org/1999/xhtml';
const HANDLES: readonly CropHandle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const ASPECT_PRESETS: readonly CropAspectPreset[] = ['free', '1:1', '4:3', '16:9'];

function el<K extends keyof HTMLElementTagNameMap>(
	doc: Document,
	tag: K,
	className = '',
	text?: string,
): HTMLElementTagNameMap[K] {
	const node = doc.createElementNS(HTML_NS, tag) as HTMLElementTagNameMap[K];
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
}

export function createCropButton(doc: Document): HTMLButtonElement {
	const t = (zh: string, en: string) => tLocale(zh, en, doc);
	const cropBtn = el(doc, 'button', 'zbf-fl-btn');
	cropBtn.type = 'button';
	cropBtn.setAttribute('data-action', 'crop-subfigure');
	cropBtn.setAttribute('aria-pressed', 'false');
	cropBtn.title = t('拖动边角裁剪子图 (X)', 'Drag corners or edges to crop (X)');
	cropBtn.append(
		createGalleryIcon(doc, 'crop', 14) as unknown as Node,
		el(doc, 'span', '', t('裁剪子图', 'Crop')),
	);
	return cropBtn;
}

export interface CropOverlayDom {
	readonly overlay: HTMLElement;
	readonly cropBox: HTMLElement;
	readonly bar: HTMLElement;
	readonly labelInput: HTMLInputElement;
	readonly dimReadout: HTMLElement;
	readonly confirmBtn: HTMLButtonElement;
	readonly feedback: HTMLElement;
	readonly resetBtn: HTMLButtonElement;
	readonly cancelBtn: HTMLButtonElement;
	readonly syncAspectButtons: (preset: CropAspectPreset) => void;
}

export function createCropOverlayDom(
	doc: Document,
	onAspectSelect: (preset: CropAspectPreset) => void,
): CropOverlayDom {
	const t = (zh: string, en: string) => tLocale(zh, en, doc);

	const overlay = el(doc, 'div', 'zbf-fl-crop-overlay');
	overlay.setAttribute('role', 'region');
	overlay.setAttribute('aria-label', t('子图裁剪区域', 'Subfigure crop selection'));

	const cropBox = el(doc, 'div', 'zbf-fl-crop-box');
	cropBox.setAttribute('data-crop-handle', 'move');
	cropBox.hidden = true;
	for (const h of HANDLES) {
		const handle = el(doc, 'span', `zbf-fl-crop-handle zbf-fl-crop-handle-${h}`);
		handle.setAttribute('data-crop-handle', h);
		cropBox.appendChild(handle);
	}
	overlay.appendChild(cropBox);

	const bar = el(doc, 'div', 'zbf-fl-crop-bar');
	const labelInput = el(doc, 'input', 'zbf-fl-crop-label');
	labelInput.type = 'text';
	labelInput.placeholder = t('子图号（如 Fig. 2a）', 'Subfigure label (e.g. Fig. 2a)');
	labelInput.setAttribute('aria-label', t('子图号', 'Subfigure label'));

	const ratioGroup = el(doc, 'div', 'zbf-fl-crop-ratios');
	const ratioBtns: HTMLButtonElement[] = [];
	for (const preset of ASPECT_PRESETS) {
		const btn = el(doc, 'button', 'zbf-fl-crop-ratio-btn', preset === 'free' ? t('自由', 'Free') : preset);
		btn.type = 'button';
		btn.setAttribute('data-aspect', preset);
		btn.setAttribute('aria-pressed', String(preset === 'free'));
		btn.addEventListener('click', () => { onAspectSelect(preset); });
		ratioBtns.push(btn);
		ratioGroup.appendChild(btn);
	}

	const dimReadout = el(doc, 'span', 'zbf-fl-crop-dims', t('等待图片加载', 'Waiting for image'));
	const confirmBtn = el(doc, 'button', 'zbf-fl-btn zbf-fl-btn-primary', t('保存子图', 'Save subfigure'));
	confirmBtn.type = 'button';
	confirmBtn.setAttribute('data-action', 'confirm-crop');
	confirmBtn.disabled = true;

	const cancelBtn = el(doc, 'button', 'zbf-fl-btn', t('取消', 'Cancel'));
	cancelBtn.type = 'button';
	cancelBtn.setAttribute('data-action', 'cancel-crop');

	const hint = el(doc, 'span', 'zbf-fl-crop-hint', t('拖动边角裁剪，拖动框内移动', 'Drag edges to crop or drag inside to move'));
	hint.title = t('按住 Shift 拖动可重新框选', 'Shift-drag to draw a new selection');
	const resetBtn = el(doc, 'button', 'zbf-fl-btn', t('重置', 'Reset'));
	resetBtn.type = 'button';
	resetBtn.setAttribute('data-action', 'reset-crop');
	const actions = el(doc, 'div', 'zbf-fl-crop-actions');
	actions.append(resetBtn, cancelBtn, confirmBtn);
	const feedback = el(doc, 'span', 'zbf-fl-crop-feedback');
	feedback.setAttribute('role', 'status');
	bar.append(hint, ratioGroup, dimReadout, labelInput, actions, feedback);

	return {
		overlay,
		cropBox,
		bar,
		labelInput,
		dimReadout,
		confirmBtn,
		feedback,
		resetBtn,
		cancelBtn,
		syncAspectButtons: (preset) => {
			for (const b of ratioBtns) b.setAttribute('aria-pressed', String(b.getAttribute('data-aspect') === preset));
		},
	};
}
