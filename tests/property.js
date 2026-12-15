import { test } from 'node:test';
import { Hegel, generators as g } from '@hegeldev/hegel';

export function property(slug, check) {
  test(slug, () => new Hegel(check)
    .databaseKey(slug)
    .settings({ profile: 'ci', testCases: Number(process.env.CASES ?? 100) })
    .runSync());
}

export const identifier = g.text({ alphabet: 'abcdefghijklmnopqrstuvwxyz0123456789_-', minSize: 1 });
export const system = g.sampledFrom(['aarch64-darwin', 'x86_64-linux']);
