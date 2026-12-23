// The Windows Zotero adapter toggles ShowRevisions while enumerating fields. Even restoring
// that setting can mark a saved document dirty. Use only COM property getters on this path.
// The adapter is constant. No document data or user input is interpolated into a command.
const COM_READER = String.raw`
$ErrorActionPreference = 'Stop'
$out = [IO.BinaryWriter]::new([Console]::OpenStandardOutput())
function Send-WordData($value) {
    $bytes = [Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $value -Compress))
    $out.Write([int]$bytes.Length)
    $out.Write($bytes)
    $out.Flush()
}
try {
    $word = [Runtime.InteropServices.Marshal]::GetActiveObject('Word.Application')
    $doc = $word.ActiveDocument
    if (!$doc) { exit 1 }
    while ($op = [Console]::ReadLine()) {
        if ($op -eq 'metadata') {
            $props = $doc.GetType().InvokeMember('CustomDocumentProperties','GetProperty',$null,$doc,$null)
            $data = ''
            for ($i = 1; $i -le 256; $i++) {
                try { $prop = [System.__ComObject].InvokeMember('Item','GetProperty',$null,$props,@("ZOTERO_PREF_$i")) }
                catch { break }
                $data += [string][System.__ComObject].InvokeMember('Value','GetProperty',$null,$prop,$null)
            }
            Send-WordData $data
        } elseif ($op -eq 'fields') {
            $codes = [Collections.Generic.List[string]]::new()
            foreach ($story in $doc.StoryRanges) {
                if ($story.StoryType -notin 1,2,3) { continue }
                foreach ($field in $story.Fields) {
                    if ($field.Type -ne 81) { continue }
                    $code = $field.Code.Text.Trim()
                    if ($code -match '^(?:ADDIN\s+)?ZOTERO_') { $codes.Add($code) }
                }
            }
            Send-WordData $codes.ToArray()
        } else { exit 1 }
    }
} catch { exit 1 }
`;

interface ReaderProcess {
	stdin: { write(text: string): Promise<unknown>; close(): Promise<unknown> };
	stdout: { readUint32(): Promise<number>; readJSON(size: number): Promise<unknown> };
	kill(): Promise<unknown>;
}

interface ReaderRuntime {
	ChromeUtils: {
		importESModule(uri: string): { Subprocess: { call(options: { command: string; arguments: string[]; stderr: string }): Promise<ReaderProcess> } };
	};
	Services: { env: { get(name: string): string } };
}

export async function openWordFieldReader(signal: AbortSignal, runtime = globalThis as unknown as ReaderRuntime) {
	const { Subprocess } = runtime.ChromeUtils.importESModule('resource://gre/modules/Subprocess.sys.mjs');
	const root = runtime.Services.env.get('SystemRoot');
	if (!/^[a-z]:\\/i.test(root)) throw new Error('Missing Windows system path');
	const proc = await Subprocess.call({
		command: root + '\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
		arguments: ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', COM_READER], stderr: 'pipe',
	});
	const stop = () => { void proc.kill().catch(() => {}); };
	if (signal.aborted) { stop(); throw new Error('Read cancelled'); }
	signal.addEventListener('abort', stop, { once: true });
	async function request(op: 'metadata' | 'fields') {
		await proc.stdin.write(op + '\n');
		const size = await proc.stdout.readUint32();
		if (!size || size > 64 * 1024 * 1024) throw new Error('Invalid Word response');
		return proc.stdout.readJSON(size);
	}
	return {
		async getDocumentData() {
			const data = await request('metadata');
			if (typeof data !== 'string') throw new Error('Invalid document data');
			return data;
		},
		async getFields(type: string) {
			if (type !== 'Field') throw new Error('Unsupported Word field type');
			const codes = await request('fields');
			if (!Array.isArray(codes) || codes.some(code => typeof code !== 'string')) throw new Error('Invalid fields');
			return codes.map((code: string) => ({ getCode: () => code }));
		},
		async cleanup() {
			signal.removeEventListener('abort', stop);
			try { await proc.stdin.close(); } finally { await proc.kill(); }
		},
	};
}
