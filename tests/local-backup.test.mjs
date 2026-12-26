import test from 'node:test';
import assert from 'node:assert/strict';
import { posix as path } from 'node:path';
import { LocalBackup } from '../src/services/local-backup.ts';
import { PluginKernel } from '../src/kernel/plugin-kernel.ts';
import { validateWorkspaceBackup } from '../src/domains/workspace/store/validate-backup.ts';
import { validateBridgeBackup, citationFile } from '../src/services/backup-files.ts';

const rating = 'ratings/item-ratings.json';
const ratingValue = n => JSON.stringify({format:'zotero-bridgeflow-item-ratings',version:1,ratings:{'1:ABCD1234':n}});
const history = JSON.stringify({version:1,records:[{itemID:1,text:'Demo et al.'}]});
function fixture(t) {
	const files=new Map([['/',null],['/work',null],['/profile',null],['/work/ratings',null],
		['/work/'+rating,ratingValue(1)],['/work/'+citationFile,history],['/work/my-api-token.json','secret']]);
	const prefs=new Map();
	const Prefs={get:k=>prefs.get(k),set:(k,v)=>prefs.set(k,v)};
	const io={
		exists:async p=>files.has(p),
		getChildren:async p=>Array.from(files.keys()).filter(k=>k!==p&&path.dirname(k)===p),
		makeDirectory:async (p,opts)=>{
			if(files.has(p)&&opts.ignoreExisting===false) throw new Error('exists');
			const parts=p.split('/').filter(Boolean);
			for(let i=1;i<=parts.length;i++)files.set('/'+parts.slice(0,i).join('/'),null);
		},
		getFile:async p=>({isSymlink:()=>false,path:p,target:p}),
		stat:async p=>({type:files.get(p)===null?'directory':'regular',size:Buffer.byteLength(files.get(p)??'')}),
		readUTF8:async p=>{if(!files.has(p))throw new Error('not found');return files.get(p);},
		writeUTF8:async (p,v)=>{files.set(p,v);},
		remove:async p=>{files.delete(p);},
		move:async (from,to)=>{
			for(const [k,v] of [...files])if(k===from||k.startsWith(from+'/')){files.set(to+k.slice(from.length),v);files.delete(k);}
		},
	};
	const host={Zotero:{Prefs,Profile:{dir:'/profile'},DataDirectory:{dir:'/library'},getMainWindow:()=>globalThis},
		IOUtils:io,PathUtils:{join:path.join,parent:path.dirname,filename:path.basename,normalize:path.normalize}};
	const kernel=new PluginKernel({prefAdapter:Prefs});
	kernel.prefs.set('backup.auto',false);
	kernel.prefs.set('backup.root','/snapshots-safe');
	kernel.prefs.set('inspector.lookup.cacheDirectory','/work');
	const service=new LocalBackup(kernel,validateWorkspaceBackup,host);
	service.start();
	t.after(async()=>{ await service.stop();kernel.shutdown(); });
	return {files,io,prefs:kernel.prefs,service};
}
test('BridgeFlow copies only approved files and imports optional citation history',async t=>{
	const {service,prefs}=fixture(t);
	await service.save();
	const [id]=await service.list();
	assert.deepEqual(await service.checked(id),{[rating]:ratingValue(1)});
	prefs.set('backup.citations',true);
	const dest=await service.save();
	assert.deepEqual(await service.checked(path.basename(dest)),{[rating]:ratingValue(1),[citationFile]:history});
	await assert.rejects(service.choose('/work/nested'));
	await assert.rejects(service.checked('../out'));
	assert.throws(()=>validateBridgeBackup({'secret.json':'{}'},validateWorkspaceBackup));
	assert.throws(()=>validateBridgeBackup({[rating]:ratingValue(6)},validateWorkspaceBackup));
	assert.throws(()=>validateBridgeBackup({[rating]:ratingValue(2).replace('{','{"apiKey":"example",')},validateWorkspaceBackup));
});
test('explicit confirmation schedules restoration; a valid pre-restore backup remains',async t=>{
	const {files,service}=fixture(t);
	const id=path.basename(await service.save());
	files.set('/work/'+rating,ratingValue(3));
	await service.request(id,()=>false);
	assert.equal(service.pending,false);
	await service.request(id,()=>true);
	assert.equal(service.pending,true);
	assert.equal(files.get('/work/'+rating),ratingValue(3));
	assert.equal(await service.resumeRestore(),true);
	assert.equal(files.get('/work/'+rating),ratingValue(1));
	assert.equal(files.get('/work/'+citationFile),history);
	assert.equal(service.pending,false);
	const safety=(await service.list()).find(i=>i!==id);
	assert.equal((await service.checked(safety))[rating],ratingValue(3));
});
test('corrupt or substituted snapshots never overwrite current data',async t=>{
	const {files,service}=fixture(t);
	const dir=await service.save(), id=path.basename(dir);
	await service.request(id,()=>true);
	files.set(dir+'/'+rating.replaceAll('/','+'),ratingValue(4));
	await assert.rejects(service.checked(id));
	assert.equal(await service.resumeRestore(),false);
	assert.equal(files.get('/work/'+rating),ratingValue(1));
});
test('partial write error rolls back all affected files before cache hydration',async t=>{
	const {files,service,io,prefs}=fixture(t);
	prefs.set('backup.citations',true);
	const dir=await service.save();
	await service.request(path.basename(dir),()=>true);
	files.set('/work/'+rating,ratingValue(5));
	files.delete('/work/'+citationFile);
	const write=io.writeUTF8;
	let failOnce=true;
	io.writeUTF8=async(p,s)=>{ if(p==='/work/'+rating&&failOnce){failOnce=false;throw new Error('test');} await write(p,s); };
	await service.resumeRestore();
	assert.equal(files.has('/work/'+citationFile),false);
	assert.equal(files.get('/work/'+rating),ratingValue(5));
	assert.equal(files.has('/profile/.bridgeflow-restore.json'),false);
	assert.equal(JSON.parse(prefs.get('backup.status')).code,'restore-failed');
});
test('automatic backups deduplicate unchanged data and only prune old automatic snapshots',async t=>{
	const {service,prefs,files}=fixture(t);
	prefs.set('backup.keep',2);
	const original=await service.save();
	assert.equal(await service.save('auto'),original);
	for(const n of [2,3,4]){
		files.set('/work/'+rating,ratingValue(n));
		await service.save('auto');
	}
	const ids=await service.list();
	assert.equal(ids.length,3);
	assert.ok(ids.includes(path.basename(original)));
	await service.stop();
	await assert.rejects(service.save());
});
