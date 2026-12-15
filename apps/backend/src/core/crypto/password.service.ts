import { Injectable } from '@nestjs/common';
import * as crypto from 'crypto';

// Node.js 24+ expone crypto.argon2Sync nativo (OpenSSL 3.2+)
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

const argon2Sync = (crypto as unknown as { argon2Sync: NodeArgon2Sync }).argon2Sync;

const DEFAULT_MEMORY_KIB = 19456; // 19 MiB (OWASP Argon2id recomendado)
const DEFAULT_PASSES = 2;
const DEFAULT_PARALLELISM = 1;
const DEFAULT_TAG_LEN = 32;

@Injectable()
export class PasswordService {
  hashPassword(plainPassword: string): string {
    const salt = crypto.randomBytes(16);
    const derived = argon2Sync('argon2id', {
      message: plainPassword,
      nonce: salt,
      memory: DEFAULT_MEMORY_KIB,
      passes: DEFAULT_PASSES,
      parallelism: DEFAULT_PARALLELISM,
      tagLength: DEFAULT_TAG_LEN,
    });

    return `$argon2id$v=19$m=${DEFAULT_MEMORY_KIB},t=${DEFAULT_PASSES},p=${DEFAULT_PARALLELISM}$${salt.toString('base64')}$${derived.toString('base64')}`;
  }

  verifyPassword(plainPassword: string, storedHash: string): boolean {
    const parts = storedHash.split('$');
    // ['', 'argon2id', 'v=19', 'm=...,t=...,p=...', saltB64, hashB64]
    if (parts.length !== 6 || parts[1] !== 'argon2id') {
      return false;
    }

    const paramsMap = new Map<string, number>();
    for (const pair of parts[3].split(',')) {
      const [k, v] = pair.split('=');
      paramsMap.set(k, Number(v));
    }

    const memory = paramsMap.get('m') ?? DEFAULT_MEMORY_KIB;
    const passes = paramsMap.get('t') ?? DEFAULT_PASSES;
    const parallelism = paramsMap.get('p') ?? DEFAULT_PARALLELISM;
    const salt = Buffer.from(parts[4], 'base64');
    const expected = Buffer.from(parts[5], 'base64');

    const actual = argon2Sync('argon2id', {
      message: plainPassword,
      nonce: salt,
      memory,
      passes,
      parallelism,
      tagLength: expected.length,
    });

    if (actual.length !== expected.length) {
      return false;
    }
    return crypto.timingSafeEqual(actual, expected);
  }

  sha256Hex(value: string): string {
    return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
  }

  generateSixDigitOtp(): string {
    return String(crypto.randomInt(100000, 1000000));
  }

  generateOpaqueToken(): string {
    return crypto.randomBytes(32).toString('hex');
  }
}
