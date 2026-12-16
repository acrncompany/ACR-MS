/**
 * Bootstrap CLI: `npm run platform:create-admin` locally; on the server, inside the backend
 * container: `docker compose exec -it backend node dist/cli/create-platform-admin.js`. Asks for name, email and password (hidden,
 * typed twice) and creates a platform (super admin) user. Weak passwords are refused by the same
 * policy as everywhere else. There is NO demo platform user anywhere: this is the only way to
 * create the first one. Runs as the app role (DATABASE_URL), audited in platform_audit_logs.
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { AppError } from '../core/errors/app-error.js';
import { CreatePlatformAdminUseCase } from '../modules/platform/domain/platform-auth.use-cases.js';
import { PlatformCliModule } from '../modules/platform/cli/platform-cli.module.js';

/** Reads one line; with `hidden`, nothing typed is echoed. */
function ask(question: string, hidden = false): Promise<string> {
  let muted = false;
  const output = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      if (!muted) process.stdout.write(chunk);
      callback();
    },
  });
  const rl = createInterface({ input: process.stdin, output, terminal: true });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer);
    });
    muted = hidden;
  });
}

async function main(): Promise<void> {
  if (!process.stdin.isTTY) {
    throw new Error(
      'Run this in an interactive terminal (the password is read from the keyboard).',
    );
  }
  const app = await NestFactory.createApplicationContext(PlatformCliModule, {
    logger: ['error', 'warn'],
  });
  try {
    const createAdmin = app.get(CreatePlatformAdminUseCase);
    const name = (await ask('Name: ')).trim();
    const email = (await ask('Email: ')).trim();
    const password = await ask('Password (hidden): ', true);
    const repeat = await ask('Repeat password: ', true);
    if (password !== repeat) throw new Error('The passwords do not match.');
    const { id } = await createAdmin.execute({ name, email, password });
    console.log(`Platform user created (${id}). Sign in at the platform app.`);
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof AppError || error instanceof Error ? error.message : error);
  process.exit(1);
});
