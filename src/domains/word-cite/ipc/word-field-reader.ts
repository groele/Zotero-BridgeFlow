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
function Assert-SourceDocument {
    $active = $word.ActiveDocument
    if (!$active -or [string]$active.FullName -cne $source -or [string]$doc.FullName -cne $source) {
        Send-WordData @{ changed = $true }
        exit 1
    }
}
try {
    $word = [Runtime.InteropServices.Marshal]::GetActiveObject('Word.Application')
    $doc = $word.ActiveDocument
    if (!$doc) { exit 1 }
    $source = [string]$doc.FullName
    if (!$source) { exit 1 }
    while ($op = [Console]::ReadLine()) {
        Assert-SourceDocument
        if ($op.StartsWith('metadata:')) {
            $expected = [Uri]::UnescapeDataString($op.Substring(9))
            if (![string]::Equals($source, $expected, [StringComparison]::OrdinalIgnoreCase)) {
                Send-WordData @{ changed = $true }
                exit 1
            }
            $op = 'metadata'
        }
        if ($op -eq 'metadata') {
            $props = $doc.GetType().InvokeMember('CustomDocumentProperties','GetProperty',$null,$doc,$null)
            $data = ''
            for ($i = 1; $i -le 256; $i++) {
                try { $prop = [System.__ComObject].InvokeMember('Item','GetProperty',$null,$props,@("ZOTERO_PREF_$i")) }
                catch { break }
                $data += [string][System.__ComObject].InvokeMember('Value','GetProperty',$null,$prop,$null)
            }
            Assert-SourceDocument
            Send-WordData @{ data = $data; name = [string]$doc.Name }
        } elseif ($op -eq 'fields') {
            $codes = [Collections.Generic.List[string]]::new()
            $stories = $doc.StoryRanges
            $storyCount = $stories.Count
            $seenStories = 0
            $main = $false
            $scanned = @{}
            foreach ($story in $stories) {
                $seenStories++
                $type = $story.StoryType
                if (!$type) { exit 1 }
                if ($type -notin 1,2,3) { continue }
                if ($type -eq 1) { $main = $true }
                $fields = $story.Fields
                $count = $fields.Count
                if ($null -eq $count) { exit 1 }
                $scanned[$type] = @{ fields = $fields; count = $count }
                $seen = 0
                foreach ($field in $fields) {
                    $seen++
                    $fieldType = $field.Type
                    if ($null -eq $fieldType) { exit 1 }
                    if ($fieldType -ne 81) { continue }
                    $code = $field.Code.Text.Trim()
                    if (!$code) { exit 1 }
                    if ($code -match '^(?:ADDIN\s+)?(?:ZOTERO(?:_|\b)|ITEM\s+CSL_|CITATION\b)') { $codes.Add($code) }
                }
                if ($seen -ne $count -or $fields.Count -ne $count) { Send-WordData @{ changed = $true }; exit 1 }
            }
            if (!$main -or $seenStories -ne $storyCount -or $stories.Count -ne $storyCount) { exit 1 }
            foreach ($entry in $scanned.Values) {
                if ($entry.fields.Count -ne $entry.count) { Send-WordData @{ changed = $true }; exit 1 }
            }
            Assert-SourceDocument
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

export class WordDocumentChanged extends Error {}

export async function openWordFieldReader(signal: AbortSignal, runtime = globalThis as unknown as ReaderRuntime) {
	signal.throwIfAborted();
	const { Subprocess } = runtime.ChromeUtils.importESModule('resource://gre/modules/Subprocess.sys.mjs');
	const root = runtime.Services.env.get('SystemRoot');
	if (!/^[a-z]:\\/i.test(root)) throw new Error('Missing Windows system path');
	const proc = await Subprocess.call({
		command: root + '\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
		arguments: ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', COM_READER], stderr: 'pipe',
	});
	let stopping: Promise<unknown> | undefined;
	const stop = () => { stopping ??= proc.kill().catch(() => {}); };
	if (signal.aborted) { stop(); throw new Error('Read cancelled'); }
	signal.addEventListener('abort', stop, { once: true });
	async function request(op: 'metadata' | 'fields', expectedPath?: string) {
		signal.throwIfAborted();
		const source = op === 'metadata' && expectedPath ? ':' + encodeURIComponent(expectedPath) : '';
		await proc.stdin.write(op + source + '\n');
		const size = await proc.stdout.readUint32();
		if (!Number.isInteger(size) || size <= 0 || size > 64 * 1024 * 1024) throw new Error('Invalid Word response');
		const result = await proc.stdout.readJSON(size);
		signal.throwIfAborted();
		if (result && typeof result === 'object' && 'changed' in result && result.changed === true) {
			throw new WordDocumentChanged();
		}
		return result;
	}
	let documentName = '';
	return {
		get documentName() { return documentName; },
		async getDocumentData(expectedPath?: string) {
			const data = await request('metadata', expectedPath);
			if (data && typeof data === 'object' && 'name' in data && typeof data.name === 'string' &&
				data.name.trim() && 'data' in data && typeof data.data === 'string') {
				documentName = data.name;
				return data.data;
			}
			documentName = '';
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
			try { if (!stopping) await proc.stdin.close(); }
			finally {
				signal.removeEventListener('abort', stop);
				stop();
				await stopping;
			}
		},
	};
}
