import type { PluginKernel } from '../../kernel/plugin-kernel.ts';
import { isChineseLocale } from '../../kernel/locale.ts';
import type { Disposable } from '../../kernel/types.ts';
import { mergeAnnotationsByIDs } from '../../services/annotation-utils.ts';
import type { UnifiedClipboardService } from '../../services/clipboard-service.ts';
import { ReaderPopupLabelsController } from './annotation-popup-labels.ts';
import { ReaderCitationPreviewController } from './citation-preview-controller.ts';

function showToast(headline: string, desc: string): void {
	try {
		const PW = (globalThis as { Zotero?: { ProgressWindow?: new (opts: { closeOnClick: boolean }) => {
			changeHeadline(text: string): void;
			addDescription(text: string): void;
			show(): void;
			startCloseTimer(ms: number): void;
		} } }).Zotero?.ProgressWindow;
		if (typeof PW !== 'function') return;
		const win = new PW({ closeOnClick: true });
		win.changeHeadline(headline);
		win.addDescription(desc);
		win.show();
		win.startCloseTimer(2400);
	} catch { /* ignore */ }
}

export class ReaderAnnotationTools {
	private unregisterListener: Disposable | null = null;
	private readonly kernel: PluginKernel;
	public readonly popupLabels: ReaderPopupLabelsController;
	public readonly citationPreview: ReaderCitationPreviewController;

	constructor(kernel: PluginKernel, clipboard?: UnifiedClipboardService) {
		this.kernel = kernel;
		this.popupLabels = new ReaderPopupLabelsController(kernel);
		this.citationPreview = new ReaderCitationPreviewController(kernel, clipboard);
	}

	register(): void {
		this.popupLabels.start();
		this.citationPreview.start();
		if (this.unregisterListener) return;
		const readerApi = (globalThis as { Zotero?: { Reader?: {
			registerEventListener?: (name: string, fn: (event: any) => void, id: string) => void;
			unregisterEventListener?: (name: string, fn: (event: any) => void) => void;
		} } }).Zotero?.Reader;
		if (typeof readerApi?.registerEventListener !== 'function') return;

		const listener = (event: { params?: { ids?: unknown[] }; doc?: Document; append?: (item: { label: string; onCommand: () => void }) => void }) => {
			const ids: number[] = Array.isArray(event?.params?.ids)
				? event.params.ids.map((v: unknown) => Number(v)).filter((n: number) => Number.isInteger(n) && n > 0)
				: [];
			if (!ids.length || typeof event?.append !== 'function') return;
			const zh = isChineseLocale(event?.doc);
			if (
				ids.length === 1
				&& this.kernel.prefs.get('modules.images.enable')
				&& this.kernel.prefs.get('workspace.research.figures')
			) {
				const images = this.kernel.ports?.get?.('images');
				const host = globalThis as unknown as {
					Zotero?: {
						Items?: { get?(id: number): { deleted?: boolean; annotationType?: string } | undefined };
						getMainWindow?(): Window | null;
					};
				};
				const ann = host.Zotero?.Items?.get?.(ids[0]);
				if (images && ann && !ann.deleted && (ann.annotationType === 'image' || ann.annotationType === 'ink')) {
					const saved = Boolean(images.isFigureBookmarked?.({ annotationID: ids[0] }));
					if (images.toggleFigureBookmark) {
						event.append({
							label: saved
								? (zh ? '取消图表收藏' : 'Remove from Figure Library')
								: (zh ? '收藏到图表素材库' : 'Bookmark to Figure Library'),
							onCommand: () => {
								void images.toggleFigureBookmark?.({ annotationID: ids[0] }).then((res) => {
									showToast(
										zh ? 'BridgeFlow 图表素材库' : 'BridgeFlow Figure Library',
										res?.ok
											? (res.saved ? (zh ? '已收藏到图表素材库' : 'Saved to Figure Library') : (zh ? '已取消图表收藏' : 'Removed from Figure Library'))
											: (zh ? '保存失败，请重试' : 'Could not update Figure Library'),
									);
								});
							},
						});
					}
					if (images.openFigureLibrary) {
						event.append({
							label: zh ? '打开图表素材库' : 'Open Figure Library',
							onCommand: () => {
								images.openFigureLibrary?.(host.Zotero?.getMainWindow?.() ?? undefined, { annotationID: ids[0] });
							},
						});
					}
				}
			}
			if (ids.length < 2 || !this.kernel.prefs.get('inspector.annotations.mergeEnable')) return;
			event.append({
				label: zh ? `合并选中的 ${ids.length} 条标注` : `Merge ${ids.length} Selected Annotations`,
				onCommand: () => {
					void mergeAnnotationsByIDs(ids).then((res) => {
						showToast(
							zh ? 'BridgeFlow 批注合并' : 'BridgeFlow Annotation Merge',
							res.ok
								? (zh ? `已合并 ${ids.length} 条标注为 1 条` : `Merged ${ids.length} annotations`)
								: (zh ? '无法合并所选批注（请确认属于同一有效附件）' : 'Unable to merge selected annotations'),
						);
					});
				},
			});
		};

		try {
			readerApi.registerEventListener('createAnnotationContextMenu', listener, this.kernel.info.id);
			this.unregisterListener = () => {
				try { readerApi.unregisterEventListener?.('createAnnotationContextMenu', listener); } catch { /* ignore */ }
			};
		} catch {
			this.unregisterListener = null;
		}
	}

	unregister(): void {
		this.popupLabels.stop();
		this.citationPreview.stop();
		this.unregisterListener?.();
		this.unregisterListener = null;
	}

	mergeByIDs(ids: readonly number[]): Promise<{ ok: boolean; keptID: number; removedCount: number }> {
		return mergeAnnotationsByIDs(ids);
	}
}
