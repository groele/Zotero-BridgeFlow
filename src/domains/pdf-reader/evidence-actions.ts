import type { PluginKernel } from '../../kernel/plugin-kernel.ts';
import { isChineseLocale } from '../../kernel/locale.ts';
import { resolveReaderOwnerWindow } from '../../services/host/host-queries.ts';
import { showHostToast } from '../../services/host/reader-margin-adapter.ts';

interface Target {
	annotationID: number;
	libraryID: number;
	type: string;
}

export function canCaptureEvidence(kernel: PluginKernel): boolean {
	return Boolean(kernel.prefs.get('modules.workspace.enable') && kernel.prefs.get('modules.pdfReader.enable')
		&& kernel.prefs.get('workspace.research.enable') && kernel.prefs.get('workspace.research.capture'));
}

export function evidenceAction(kernel: PluginKernel, reader: unknown, target: Target) {
	if (!canCaptureEvidence(kernel) || !['highlight', 'underline'].includes(target.type)
		|| !Number.isSafeInteger(target.annotationID) || target.annotationID <= 0
		|| !Number.isSafeInteger(target.libraryID) || target.libraryID <= 0) return null;
	const owner = resolveReaderOwnerWindow(reader);
	if (!owner || owner.closed) return null;
	const project = () => kernel.ports.get('workspace')?.getEvidenceProject?.(owner, target.libraryID);
	const save = async (choose = false): Promise<boolean> => {
		const ws = kernel.ports.get('workspace');
		if (owner.closed || !canCaptureEvidence(kernel) || !ws?.captureAnnotation) return false;
		try {
			return await ws.captureAnnotation(owner, target.annotationID, choose);
		} catch {
			const zh = isChineseLocale(owner.document);
			showHostToast('Zotero BridgeFlow', zh ? '证据未保存，请重试' : 'Could not save evidence. Try again.');
			return false;
		}
	};
	return { project, save };
}

export function appendEvidenceActions(kernel: PluginKernel, event: {
	reader?: { type?: string };
	append(item: { label: string; onCommand(): void }): void;
}, ann: { id: number; libraryID: number; annotationType: string }, zh: boolean): void {
	if (event.reader?.type && event.reader.type !== 'pdf') return;
	const action = evidenceAction(kernel, event.reader, {
		annotationID: ann.id, libraryID: ann.libraryID, type: ann.annotationType,
	});
	if (!action || !kernel.ports.get('workspace')?.captureAnnotation) return;
	const name = action.project();
	event.append({
		label: name ? (zh ? `存到 · ${name}` : `Save to · ${name}`) : (zh ? '存为证据…' : 'Save as evidence…'),
		onCommand: () => { void action.save(!name || action.project() !== name); },
	});
	if (name) event.append({
		label: zh ? '切换项目并保存…' : 'Choose another project…',
		onCommand: () => { void action.save(true); },
	});
}
