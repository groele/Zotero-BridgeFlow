import type { PluginKernel } from '../../../kernel/plugin-kernel.ts';
import { galEl } from './gallery-styles.ts';

const BAR_ID = 'zbf-gal-sel-bar';

export function syncGallerySelectionBar(opts: {
	readonly doc: Document;
	readonly win: Window;
	readonly panel: HTMLElement | null;
	readonly selectedIDs: ReadonlySet<number>;
	readonly zh: boolean;
	readonly kernel: PluginKernel;
	readonly onClear: () => void;
}): void {
	const { doc, win, panel, selectedIDs, zh, kernel, onClear } = opts;
	if (!panel) return;
	const existing = panel.querySelector(`#${BAR_ID}`) as HTMLElement | null;
	if (selectedIDs.size < 2) {
		existing?.remove();
		return;
	}
	const ids = [...selectedIDs];
	const bar = existing ?? galEl(doc, 'div');
	bar.id = BAR_ID;
	bar.className = 'zbf-gal-sel-bar';
	bar.textContent = '';

	const lbl = galEl(doc, 'span');
	lbl.className = 'zbf-gal-sel-count';
	lbl.textContent = zh ? `已选 ${ids.length} 篇` : `${ids.length} selected`;
	bar.appendChild(lbl);

	const addBtn = (text: string, primary: boolean, onClick: (btn: HTMLButtonElement) => void) => {
		const btn = galEl(doc, 'button');
		btn.type = 'button';
		btn.className = primary ? 'zbf-gal-sel-btn primary' : 'zbf-gal-sel-btn';
		btn.textContent = text;
		btn.addEventListener('click', (ev) => { ev.stopPropagation(); onClick(btn); });
		bar.appendChild(btn);
	};

	const wsPort = kernel.ports.get('workspace');
	if (wsPort) {
		addBtn(zh ? '打开并归组' : 'Open as Group', false, () => {
			const groupName = zh ? `画廊精选 (${ids.length})` : `Gallery Selection (${ids.length})`;
			void Promise.all(ids.slice(0, 12).map((id) => wsPort.focusOrOpenItem({ itemID: id, preferExistingTab: true }, win)))
				.then(() => { wsPort.groupOpenTabsByItemIDs(groupName, ids, win); });
		});
	}

	if (kernel.prefs.get('workspace.enableAnnotationMatrix')) {
		addBtn(zh ? '对比矩阵' : 'Matrix', false, () => {
			const title = zh ? `画廊已选 (${ids.length})` : `Gallery Selected (${ids.length})`;
			const vn = kernel.ports.get('visual-notes');
			if (vn) vn.openMatrix(win, title, ids);
			else kernel.bus.emit('visual-notes:open-matrix', { win, title, itemIDs: ids });
		});
	}

	const wordPort = kernel.prefs.get('modules.wordCite.enable') ? kernel.ports.get('word-cite') : undefined;
	if (wordPort) {
		const defaultWordLabel = zh ? '插入 Word' : 'Insert Word';
		addBtn(defaultWordLabel, true, (btn) => {
			btn.disabled = true;
			btn.textContent = zh ? '插入中…' : 'Inserting…';
			void wordPort.insertItems(ids, win).then((res) => {
				btn.textContent = res.status === 'inserted'
					? (zh ? `✓ 已插 ${res.itemCount} 篇` : `✓ Inserted ${res.itemCount}`)
					: res.status === 'non-word'
						? (zh ? '未连接 Word' : 'No Word')
						: (zh ? '插入未完成' : 'Incomplete');
			}).catch(() => {
				btn.textContent = zh ? '插入失败' : 'Failed';
			}).finally(() => {
				doc.defaultView?.setTimeout?.(() => {
					if (btn.isConnected) { btn.disabled = false; btn.textContent = defaultWordLabel; }
				}, 1800);
			});
		});
	}

	addBtn(zh ? '取消' : 'Clear', false, () => onClear());

	if (!bar.isConnected) panel.appendChild(bar);
}
