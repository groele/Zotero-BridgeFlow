/** Preserve the current text node (and any selection) when its label is unchanged. */
export function setPanelText(element: HTMLElement, text: string): void {
	if (element.textContent !== text) element.textContent = text;
}

/** Avoid redundant reflected attribute mutations during host item changes. */
export function setPanelProperty<T extends HTMLElement, K extends keyof T>(element: T, key: K, value: T[K]): void {
	if (element[key] !== value) element[key] = value;
}

export function setPanelAttribute(element: HTMLElement, name: 'aria-label' | 'role', value: string | null): void {
	if (element.getAttribute?.(name) === value) return;
	if (value === null) element.removeAttribute?.(name);
	else element.setAttribute?.(name, value);
}
