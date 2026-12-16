import * as crypto from 'crypto';

type NodeArgon2Sync = (
  algorithm: 'argon2d' | 'argon2i' | 'argon2id',
  parameters: {
    message: string | Buffer;
    nonce: Buffer;
    parallelism: number;
    tagLength: number;
    memory: number;
    passes: number;
  },
) => Buffer;

const maybeArgon2Sync = (crypto as unknown as { argon2Sync?: NodeArgon2Sync }).argon2Sync;

const DEFAULT_MEMORY_KIB = 19456;
const DEFAULT_PASSES = 2;
const DEFAULT_PARALLELISM = 1;
const DEFAULT_TAG_LEN = 32;

const DEFAULT_SCRYPT_N = 16384;
const DEFAULT_SCRYPT_R = 8;
const DEFAULT_SCRYPT_P = 1;

export function hashPasswordForRuntime(plainPassword: string): string {
  const salt = crypto.randomBytes(16);

  if (typeof maybeArgon2Sync === 'function') {
    const derived = maybeArgon2Sync('argon2id', {
      message: plainPassword,
      nonce: salt,
      memory: DEFAULT_MEMORY_KIB,
      passes: DEFAULT_PASSES,
      parallelism: DEFAULT_PARALLELISM,
      tagLength: DEFAULT_TAG_LEN,
    });

    return `$argon2id$v=19$m=${DEFAULT_MEMORY_KIB},t=${DEFAULT_PASSES},p=${DEFAULT_PARALLELISM}$${salt.toString('base64')}$${derived.toString('base64')}`;
  }

  const derived = crypto.scryptSync(plainPassword, salt, DEFAULT_TAG_LEN, {
    N: DEFAULT_SCRYPT_N,
    r: DEFAULT_SCRYPT_R,
    p: DEFAULT_SCRYPT_P,
    maxmem: 64 * 1024 * 1024,
  });
  return `$scrypt$N=${DEFAULT_SCRYPT_N},r=${DEFAULT_SCRYPT_R},p=${DEFAULT_SCRYPT_P}$${salt.toString('base64')}$${derived.toString('base64')}`;
}
