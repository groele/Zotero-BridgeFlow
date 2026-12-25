export function bindPreferenceTabs(pane: Element, ensureStyles: () => void): () => void {
	const tabs = Array.from(pane.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
	if (!tabs.length) return () => {};
	const panels = Array.from(pane.querySelectorAll<HTMLElement>('[role="tabpanel"]'));
	const controller = new (pane.ownerDocument.defaultView?.AbortController ?? AbortController)();
	const options = { signal: controller.signal };
	const selectTab = (id: string | null, focus = false) => {
		const target = tabs.find(tab => tab.dataset.zbfTab === id);
		if (!target || !panels.some(panel => panel.dataset.zbfPanel === id)) return;
		for (const tab of tabs) {
			tab.setAttribute('aria-selected', String(tab === target));
			tab.tabIndex = tab === target ? 0 : -1;
		}
		for (const panel of panels) panel.hidden = panel.dataset.zbfPanel !== id;
		if (id === 'inspector') ensureStyles();
		if (focus) target.focus();
	};
	tabs.forEach((tab, i) => {
		tab.addEventListener('click', () => selectTab(tab.dataset.zbfTab ?? null), options);
		tab.addEventListener('keydown', ev => {
			if (ev.defaultPrevented || ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
			let next: number;
			switch (ev.key) {
				case 'Home': next = 0; break;
				case 'End': next = tabs.length - 1; break;
				case 'ArrowLeft': next = i - 1; break;
				case 'ArrowRight': next = i + 1; break;
				case 'ArrowUp':
				case 'ArrowDown': {
					const width = tabs.filter(other => other.offsetTop === tab.offsetTop).length;
					next = i + (ev.key === 'ArrowDown' ? width : -width);
					break;
				}
				default: return;
			}
			ev.preventDefault();
			ev.stopPropagation();
			selectTab(tabs[(next + tabs.length) % tabs.length].dataset.zbfTab ?? null, true);
		}, options);
	});
	for (const button of pane.querySelectorAll('[data-zbf-jump]')) {
		button.addEventListener('click', () => selectTab(button.getAttribute('data-zbf-jump'), true), options);
	}
	return () => controller.abort();
}
