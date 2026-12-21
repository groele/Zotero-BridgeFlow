/** Keep the pointer menu independent of Gecko's native select popup and preview reflows. */
export function bindAttachmentMenu(select: HTMLSelectElement, signal: AbortSignal, choose: (id: number) => void): void {
	const doc = select.ownerDocument;
	const win = doc.defaultView;
	if (!win || !select.showPopover) return;
	const menu = doc.createElementNS('http://www.w3.org/1999/xhtml', 'div');
	menu.popover = 'auto';
	menu.className = 'zbf-preview-attachments';
	menu.setAttribute('role', 'menu');
	menu.addEventListener('toggle', () => {
		if (!menu.matches(':popover-open')) menu.remove();
	}, { signal });
	signal.addEventListener('abort', () => menu.remove(), { once: true });
	select.addEventListener('mousedown', event => {
		if (event.button === 0 && !select.disabled) event.preventDefault();
	}, { signal });
	select.addEventListener('click', event => {
		if (event.button !== 0 || select.disabled) return;
		const rect = select.getBoundingClientRect();
		const below = win.innerHeight - rect.bottom - 8;
		const above = rect.top - 8;
		const up = below < Math.min(300, select.options.length * 30 + 10) && above > below;
		const width = Math.min(win.innerWidth - 16, Math.max(360, rect.width));
		Object.assign(menu.style, {
			width: width + 'px', maxHeight: Math.min(360, up ? above : below) + 'px',
			left: Math.max(8, Math.min(rect.left, win.innerWidth - width - 8)) + 'px',
			top: up ? 'auto' : rect.bottom + 3 + 'px',
			bottom: up ? win.innerHeight - rect.top + 3 + 'px' : 'auto',
		});
		const signature = select.getAttribute('data-sig');
		const rows = Array.from(select.options, option => {
			const row = doc.createElementNS('http://www.w3.org/1999/xhtml', 'button');
			row.setAttribute('type', 'button');
			row.setAttribute('role', 'menuitemradio');
			row.setAttribute('aria-checked', String(option.selected));
			row.textContent = option.textContent;
			row.title = option.title;
			row.onclick = () => {
				menu.hidePopover();
				select.focus({ preventScroll: true });
				if (select.getAttribute('data-sig') === signature && option.parentNode === select && !option.selected)
					choose(Number(option.value));
			};
			return row;
		});
		menu.replaceChildren(...rows);
		select.parentElement?.append(menu);
		try { menu.showPopover(); } catch { menu.remove(); return; }
		event.preventDefault();
		event.stopPropagation();
		const active = rows[select.selectedIndex];
		if (active) menu.scrollTop = active.offsetTop - (menu.clientHeight - active.offsetHeight) / 2;
	}, { signal });
}
