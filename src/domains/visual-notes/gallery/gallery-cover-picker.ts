import { listCoverFigures, readChoice, saveChoice } from '../../../services/gallery-figure-covers.ts';
import { makeAbortController } from '../../../services/pdf-cover-queue.ts';
import { createGallerySvgIcon } from './gallery-icons.ts';
import { galEl } from './gallery-styles.ts';

export function createCoverPicker(doc: Document, zh: boolean, mode: string) {
	let closeCurrent: (() => void) | undefined;
	const restore = zh ? '恢复默认' : 'Restore default';
	const modes: Record<string, string> = zh
		? { toc: '自动优选', tocOnly: 'TOC 摘要图', figure: '正文首图', page: 'PDF 首页' }
		: { toc: 'Automatic', tocOnly: 'TOC graphic', figure: 'First figure', page: 'First page' };
	const button = (name: string, label: string) => {
		const el = galEl(doc, 'button');
		el.className = 'zbf-cover-' + name;
		el.type = 'button';
		el.setAttribute('aria-label', label);
		return el;
	};
	const open = (id: number, trigger: HTMLButtonElement) => {
		closeCurrent?.();
		const ctrl = makeAbortController(doc.defaultView);
		const dialog = galEl(doc, 'dialog');
		dialog.className = 'zbf-cover-dialog';
		const title = zh ? '选择封面' : 'Choose a cover';
		dialog.setAttribute('aria-label', title);
		const heading = galEl(doc, 'strong');
		heading.textContent = title;
		const bar = galEl(doc, 'header');
		const article = galEl(doc, 'div');
		article.className = 'zbf-cover-paper';
		article.textContent = trigger.closest('.zbf-gal-card')?.querySelector('.zbf-gal-title')?.textContent?.trim() || '';
		article.title = article.textContent;
		const grid = galEl(doc, 'div');
		grid.className = 'zbf-cover-tiles';
		const status = galEl(doc, 'span');
		status.setAttribute('role', 'status');
		const loading = zh ? '正在查找图表…' : 'Finding figures…';
		status.textContent = loading;
		const current = readChoice(id);
		const footer = galEl(doc, 'footer');
		const reset = button('reset', restore);
		reset.append(createGallerySvgIcon(doc, 'restore'), restore);
		reset.hidden = !current;
		const source = galEl(doc, 'span');
		source.className = 'zbf-cover-source-label';
		source.textContent = current ? (zh ? '手选 · ' : 'Manual · ') + current.entry.label : modes[mode] || modes.toc;
		const close = () => {
			if (ctrl.signal.aborted) return;
			ctrl.abort();
			closeCurrent = undefined;
			dialog.close();
			dialog.remove();
			if (trigger.isConnected) trigger.focus({ preventScroll: true });
		};
		closeCurrent = close;
		let failed = false;
		const apply = (choice?: Parameters<typeof saveChoice>[1], url?: string) => {
			try { saveChoice(id, choice, url); close(); }
			catch { failed = true; status.textContent = zh ? '保存失败，请重试。' : 'Could not save. Try again.'; }
		};
		reset.onclick = () => apply();
		const cancel = button('close', zh ? '关闭' : 'Close');
		cancel.appendChild(createGallerySvgIcon(doc, 'close', 18));
		cancel.onclick = close;
		bar.append(heading, source, cancel);
		const search = galEl(doc, 'input');
		search.type = 'search';
		search.className = 'zbf-cover-search';
		search.hidden = true;
		search.placeholder = zh ? '按图号、页码或图注筛选' : 'Filter by label, page or caption';
		search.setAttribute('aria-label', search.placeholder);
		const tiles: HTMLButtonElement[] = [];
		let done = false;
		const filter = () => {
			const query = search.value.trim().toLowerCase();
			let count = 0;
			for (const tile of tiles) {
				tile.hidden = !!query && !((tile.textContent || '') + ' ' + tile.title).toLowerCase().includes(query);
				if (!tile.hidden) count++;
			}
			if (failed) return;
			if (query && !count) status.textContent = zh ? '没有匹配的图表' : 'No matching figures';
			else if (!done) status.textContent = loading;
			else if (count) status.textContent = zh ? count + ' 张图表 · 点击即可设为封面' : count + ' available · Click to set cover';
		};
		search.oninput = filter;
		grid.onkeydown = e => {
			if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
			const visible = tiles.filter(t => !t.hidden);
			const i = visible.indexOf(doc.activeElement as HTMLButtonElement);
			if (i < 0) return;
			e.preventDefault();
			const columns = visible.filter(t => t.offsetTop === visible[0].offsetTop).length;
			const step: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns, Home: -i, End: visible.length - i - 1 };
			visible[i + step[e.key]]?.focus();
		};
		footer.append(status, reset);
		dialog.append(bar, article, search, grid, footer);
		dialog.addEventListener('close', close, { once: true });
		doc.documentElement.appendChild(dialog);
		dialog.showModal();
		void listCoverFigures(id, doc, ctrl.signal, (entry, url, stamp) => {
			if (ctrl.signal.aborted) return;
			const page = zh ? '第 ' + entry.pageNumber + ' 页' : 'p. ' + entry.pageNumber;
			const tile = button('tile', entry.label + ' · ' + page);
			const img = galEl(doc, 'img');
			img.src = url;
			img.alt = '';
			img.decoding = 'async';
			const label = galEl(doc, 'b');
			label.textContent = entry.label;
			const meta = galEl(doc, 'span');
			meta.append(label, page);
			tile.title = entry.caption;
			const active = current?.stamp === stamp && current.entry.id === entry.id;
			tile.setAttribute('aria-pressed', String(active));
			if (active) {
				const badge = galEl(doc, 'span');
				badge.className = 'zbf-cover-selected';
				badge.append(createGallerySvgIcon(doc, 'check', 14), zh ? '当前' : 'Current');
				tile.appendChild(badge);
			}
			tile.append(img, meta);
			tile.onclick = () => active ? close() : apply({ entry, stamp }, url);
			tiles.push(tile);
			grid.appendChild(tile);
			if (tiles.length === 7) search.hidden = false;
			if (search.value) filter();
		}).catch(() => false).then(ok => {
			if (ctrl.signal.aborted || failed) return;
			done = true;
			if (tiles.length) { filter(); return; }
			const empty = galEl(doc, 'div');
			empty.className = 'zbf-cover-empty';
			empty.append(createGallerySvgIcon(doc, 'image', 28), !ok
				? (zh ? '请确认 PDF 已下载且不超过 80 MiB。' : 'Check that the PDF is local and at most 80 MiB.')
				: (zh ? '未找到可裁剪的图表' : 'No usable figures found'));
			grid.appendChild(empty);
			status.textContent = zh ? '已保留原封面' : 'Cover unchanged';
		});
	};
	return {
		attach(cover: HTMLElement, id: number) {
			let tools = cover.querySelector<HTMLElement>('.zbf-cover-tools');
			if (!tools) {
				tools = galEl(doc, 'div');
				tools.className = 'zbf-cover-tools';
				const label = zh ? '换封面' : 'Cover';
				const edit = button('edit', label);
				edit.append(createGallerySvgIcon(doc, 'image', 15), label);
				const reset = button('quick-reset', restore);
				reset.title = restore;
				reset.appendChild(createGallerySvgIcon(doc, 'restore', 15));
				reset.onclick = () => {
					try { saveChoice(id); reset.hidden = true; edit.focus({ preventScroll: true }); }
					catch { open(id, edit); }
				};
				edit.onclick = () => open(id, edit);
				for (const event of ['click', 'keydown', 'dblclick', 'mousedown', 'pointerdown']) tools.addEventListener(event, e => e.stopPropagation());
				tools.append(edit, reset);
				cover.appendChild(tools);
			}
			const current = readChoice(id);
			const reset = tools.querySelector<HTMLButtonElement>('.zbf-cover-quick-reset')!;
			reset.hidden = !current;
			reset.title = restore + ' · ' + (modes[mode] || modes.toc);
		},
		dispose() { closeCurrent?.(); },
	};
}
