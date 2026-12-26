import { readBackup, readBriefNotesBackup, readReadingProgressBackup } from './workspace-schema.ts';

/** Use exactly the same schema as the three live workspace stores. */
export function validateWorkspaceBackup(path: string, text: string): void {
	switch (path) {
		case 'workspace/workspace-snapshots.json': readBackup(text); break;
		case 'reading/reading-progress.json': readReadingProgressBackup(text); break;
		case 'reading/brief-notes.json': readBriefNotesBackup(text); break;
		default: throw new Error('Unknown workspace file');
	}
}
