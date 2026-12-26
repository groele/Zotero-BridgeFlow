import type { LocalBackup } from '../services/local-backup.ts';
import type { UnifiedPrefService } from '../kernel/pref-service.ts';
import { tLocale } from '../kernel/locale.ts';

/** Bound by the running plug-in, so the preference bundle never embeds storage code. */
export function bindBackupSettings(doc: Document, service: LocalBackup, prefs: UnifiedPrefService): () => void {
	const win = doc.defaultView;
	const el = (key: string) => doc.getElementById('zbf-backup-' + key);
	const select = el('list') as HTMLSelectElement | null;
	const root = el('root') as HTMLInputElement | null;
	const status = el('status');
	if (!win || !select || !root || !status) return () => {};
	const controller = new win.AbortController();
	const signal = controller.signal;
	let busy = false;
	let revision = 0;
	let verified = '';
	select.addEventListener('change', () => {
		verified = '';
		text(service.pending ? 'scheduled' : 'flow-selection');
		update();
	}, {signal});
	const text = (id: string, args: Record<string,string> = {}) => {
		if (signal.aborted) return;
		status.setAttribute('data-l10n-args',JSON.stringify(args));
		status.setAttribute('data-l10n-id','zbf-backup-' + id);
	};
	const update = () => {
		if (signal.aborted) return;
		const pending = service.pending;
		for (const id of ['save','choose','default','open','verify','restore','cancel','list','refresh']) {
			const button = el(id);
			const disabled = busy || (id==='list' && !select.value) || (id==='restore' && verified!==select.value) || (['verify','restore'].includes(id) && !select.value) ||
				(pending && ['choose','default','restore'].includes(id)) || (!pending && id==='cancel');
			button?.toggleAttribute('disabled',disabled);
		}
		el('cancel')?.toggleAttribute('hidden',!pending);
	};
	const lastResult = () => {
		if (service.pending) { text('scheduled'); return; }
		try {
			const {code,at} = JSON.parse(prefs.get('backup.status'));
			if (['saved','empty','failed','restored','restore-failed','cancelled'].includes(code)) {
				text(code,{time:new Date(at).toLocaleString()});
				return;
			}
		} catch { /* First run */ }
		text('ready');
	};
	const refresh = async (selected = select.value) => {
		const seq = ++revision;
		verified = '';
		const previous = selected;
		select.replaceChildren();
		update();
		try {
			root.value = service.directory;
			root.placeholder = service.directory;
			root.title = service.directory;
			const ids = await service.list();
			if (signal.aborted || seq !== revision) return;
			const frag = doc.createDocumentFragment();
			for (const id of ids) {
				const option = doc.createElementNS('http://www.w3.org/1999/xhtml','option') as HTMLOptionElement;
				option.value = id;
				const date = id.slice(0,16).replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, '$1-$2-$3T$4:$5:$6Z');
				option.textContent = new Date(date).toLocaleString() + ' · ' + id.slice(-6);
				frag.appendChild(option);
			}
			if (!ids.length) {
				const empty = doc.createElementNS('http://www.w3.org/1999/xhtml','option') as HTMLOptionElement;
				empty.value = '';
				empty.setAttribute('data-l10n-id','zbf-backup-flow-empty-list');
				frag.appendChild(empty);
			}
			select.appendChild(frag);
			if (previous && ids.includes(previous)) select.value = previous;
			lastResult();
		} catch { if (seq===revision) text('unavailable'); }
		finally { update(); }
	};
	const on = (key: string, run: () => Promise<void>) => {
		const button = el(key);
		if (!button) return;
		button.addEventListener('command', async () => {
			if (busy || signal.aborted || button.hasAttribute('disabled')) return;
			busy=true;
			update();
			text('working');
			try { await run(); }
			catch { text('unavailable'); }
			finally { busy=false; update(); }
		}, {signal});
	};
	on('choose',async ()=>{
		const cu = (win as unknown as {ChromeUtils?: typeof ChromeUtils}).ChromeUtils ?? ChromeUtils;
		const picker = new (cu.importESModule('chrome://zotero/content/modules/filePicker.mjs') as {FilePicker:new()=>Picker}).FilePicker();
		picker.init(win,tLocale('选择备份根目录','Choose the backup root',doc),picker.modeGetFolder);
		if (await picker.show()===picker.returnOK && picker.file && !signal.aborted) await service.choose(String(picker.file));
		await refresh();
	});
	on('default',async ()=>{ await service.choose(''); await refresh(); });
	on('save',async ()=>{ const path = await service.save(); await refresh(path.split(/[\\/]/).pop()); });
	on('open',async ()=>{ await service.open(); await refresh(); });
	on('refresh', async ()=>{ await refresh(); });
	on('verify',async ()=>{
		const id = select.value, seq = revision;
		verified = '';
		const files = await service.checked(id);
		if (select.value !== id || seq !== revision || signal.aborted) return;
		verified = id;
		text('valid',{count:String(Object.keys(files).length)});
	});
	on('cancel',async ()=>{ service.cancel(); await refresh(); });
	on('restore',async ()=>{
		const id = select.value;
		if (!verified || verified !== id) return;
		verified = '';
		await service.request(id,paths=>!signal.aborted && win.confirm(
			tLocale('下次启动时先保护现有数据，再替换以下文件。未包含的文件保持不变。确定继续？',
				'At next startup, protect existing data, then replace only these files. Continue?',doc)+
			'\n\n'+id+'\n'+paths.join('\n')));
		await refresh();
	});
	const schedule = () => {
		const disabled = !prefs.get('backup.auto');
		el('plan')?.setAttribute('data-disabled',String(disabled));
		for (const key of ['hours','keep']) el(key)?.toggleAttribute('disabled',disabled);
	};
	schedule();
	const unbindSchedule = prefs.observeKeys(['backup.auto'],schedule);
	const unwatch = prefs.observeKeys(['backup.root','backup.pending','backup.status'],()=>{ if (!busy) void refresh(); });
	void refresh();
	return ()=>{ controller.abort(); unwatch(); unbindSchedule(); };
}

interface Picker {
	modeGetFolder: number;
	returnOK: number;
	file: string;
	init(win: Window, title:string, mode:number):void;
	show():Promise<number>;
}
