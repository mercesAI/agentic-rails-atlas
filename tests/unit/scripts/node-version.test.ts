import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * The build's Node version is named twice: package.json (devEngines.runtime, which pnpm downloads into
 * node_modules/) and .nvmrc (read by nvm, by the workflow's setup-node and by Cloudflare's build image).
 */
const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
  engines: { node: string };
  devEngines: { runtime: { name: string; version: string } };
};
const parts = (version: string): number[] => version.split('.').map(Number);

describe('the Node version', () => {
  it('is the same exact version in package.json and .nvmrc', () => {
    expect(pkg.devEngines.runtime.name).toBe('node');
    expect(pkg.devEngines.runtime.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(readFileSync('.nvmrc', 'utf8').trim()).toBe(pkg.devEngines.runtime.version);
  });

  it('is not older than the oldest version package.json allows', () => {
    const oldest = parts(pkg.engines.node.replace('>=', ''));
    const used = parts(pkg.devEngines.runtime.version);
    const at = used.findIndex((n, i) => n !== oldest[i]);
    expect(at < 0 || used[at]! > oldest[at]!).toBe(true);
  });
});
