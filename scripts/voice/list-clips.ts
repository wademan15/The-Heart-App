import { CLIPS } from '../../services/voiceCatalog.ts';

const output = CLIPS.map(({ id, text, role }) => ({ id, text, role }));
process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
