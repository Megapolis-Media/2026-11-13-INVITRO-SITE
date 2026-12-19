import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const directory = 'work/microservices-rehearsal';
await mkdir(directory, { recursive: true, mode: 0o700 });
for (const name of ['mail.token', 'metrics.token', 'identity.token', 'participation.token']) {
  try {
    // Docker mounts these fixture tokens into containers that run with a different UID.
    await writeFile(join(directory, name), randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o444 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
}
