import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';
import type { EnvConfig } from '../../config/env.config';

export interface EnvelopeEncryptedPayload {
  ciphertext: string;
  iv: string;
  authTag: string;
  encryptedDek: string;
  keyVersion: number;
  keySource?: 'APP_KEK' | 'SMTP_ENCRYPTION_KEY';
}

export interface SmtpEncryptionKeyStatus {
  usesDedicatedKey: boolean;
  envVarName: 'SMTP_ENCRYPTION_KEY' | 'APP_KEK_V1';
  keyVersion: number;
}

@Injectable()
export class EnvelopeCryptoService {
  private readonly kekRegistry = new Map<number, Buffer>();
  private readonly smtpKek: Buffer | null;
  private readonly activeKeyVersion = 1;

  constructor(private readonly configService: ConfigService<EnvConfig, true>) {
    const kekV1Hex = this.configService.get('APP_KEK_V1', { infer: true });
    this.kekRegistry.set(1, Buffer.from(kekV1Hex, 'hex'));

    const smtpKeyHex = this.configService.get('SMTP_ENCRYPTION_KEY', { infer: true });
    this.smtpKek =
      smtpKeyHex && /^[0-9a-fA-F]{64}$/.test(smtpKeyHex)
        ? Buffer.from(smtpKeyHex, 'hex')
        : null;

    // Soporte de rotación futura de KEK (APP_KEK_V2, APP_KEK_V3, ...)
    for (let version = 2; version <= 10; version += 1) {
      const extraHex = process.env[`APP_KEK_V${version}`];
      if (extraHex && /^[0-9a-fA-F]{64}$/.test(extraHex)) {
        this.kekRegistry.set(version, Buffer.from(extraHex, 'hex'));
      }
    }
  }

  private getKek(version: number, keySource: 'APP_KEK' | 'SMTP_ENCRYPTION_KEY' = 'APP_KEK'): Buffer {
    if (keySource === 'SMTP_ENCRYPTION_KEY') {
      if (!this.smtpKek) {
        throw new Error(
          'SMTP_ENCRYPTION_KEY no está configurada en .env para descifrar una credencial SMTP cifrada con clave dedicada.',
        );
      }
      return this.smtpKek;
    }
    const kek = this.kekRegistry.get(version);
    if (!kek) {
      throw new Error(`No existe clave KEK configurada para keyVersion=${version}`);
    }
    return kek;
  }

  getSmtpEncryptionStatus(): SmtpEncryptionKeyStatus {
    return {
      usesDedicatedKey: Boolean(this.smtpKek),
      envVarName: this.smtpKek ? 'SMTP_ENCRYPTION_KEY' : 'APP_KEK_V1',
      keyVersion: this.activeKeyVersion,
    };
  }

  /**
   * Cifra un texto plano mediante Envelope Encryption AES-256-GCM (DEK por registro + KEK externa).
   */
  encryptEnvelope(
    plaintext: string,
    keyVersion = this.activeKeyVersion,
    keySource: 'APP_KEK' | 'SMTP_ENCRYPTION_KEY' = 'APP_KEK',
  ): EnvelopeEncryptedPayload {
    const kek = this.getKek(keyVersion, keySource);
    const dek = randomBytes(32);

    // 1. Cifrar payload con DEK
    const dataIv = randomBytes(12);
    const dataCipher = createCipheriv('aes-256-gcm', dek, dataIv);
    const ciphertextBuf = Buffer.concat([
      dataCipher.update(plaintext, 'utf8'),
      dataCipher.final(),
    ]);
    const dataAuthTag = dataCipher.getAuthTag();

    // 2. Cifrar DEK con KEK externa
    const dekIv = randomBytes(12);
    const dekCipher = createCipheriv('aes-256-gcm', kek, dekIv);
    const wrappedDek = Buffer.concat([dekCipher.update(dek), dekCipher.final()]);
    const dekAuthTag = dekCipher.getAuthTag();

    // Empaquetar DEK cifrada: iv(12) + authTag(16) + wrappedDek(32) en base64
    const encryptedDek = Buffer.concat([dekIv, dekAuthTag, wrappedDek]).toString('base64');

    return {
      ciphertext: ciphertextBuf.toString('base64'),
      iv: dataIv.toString('base64'),
      authTag: dataAuthTag.toString('base64'),
      encryptedDek,
      keyVersion,
      ...(keySource !== 'APP_KEK' ? { keySource } : {}),
    };
  }

  /**
   * Descifra un sobre AES-256-GCM previamente generado por encryptEnvelope.
   */
  decryptEnvelope(payload: EnvelopeEncryptedPayload): string {
    const kek = this.getKek(payload.keyVersion, payload.keySource ?? 'APP_KEK');
    const packedDek = Buffer.from(payload.encryptedDek, 'base64');
    const dekIv = packedDek.subarray(0, 12);
    const dekAuthTag = packedDek.subarray(12, 28);
    const wrappedDek = packedDek.subarray(28);

    const dekDecipher = createDecipheriv('aes-256-gcm', kek, dekIv);
    dekDecipher.setAuthTag(dekAuthTag);
    const dek = Buffer.concat([dekDecipher.update(wrappedDek), dekDecipher.final()]);

    const dataDecipher = createDecipheriv(
      'aes-256-gcm',
      dek,
      Buffer.from(payload.iv, 'base64'),
    );
    dataDecipher.setAuthTag(Buffer.from(payload.authTag, 'base64'));
    const plaintextBuf = Buffer.concat([
      dataDecipher.update(Buffer.from(payload.ciphertext, 'base64')),
      dataDecipher.final(),
    ]);

    return plaintextBuf.toString('utf8');
  }

  /**
   * Cifrado compacto en una sola cadena JSON-base64 (usado para ten_colegios.db_password_encrypted).
   */
  encryptCompact(plaintext: string, keyVersion = this.activeKeyVersion): string {
    const envelope = this.encryptEnvelope(plaintext, keyVersion, 'APP_KEK');
    return Buffer.from(JSON.stringify(envelope), 'utf8').toString('base64');
  }

  decryptCompact(compactToken: string): string {
    const decoded = JSON.parse(
      Buffer.from(compactToken, 'base64').toString('utf8'),
    ) as EnvelopeEncryptedPayload;
    return this.decryptEnvelope(decoded);
  }

  /**
   * Cifra contraseñas o API keys SMTP usando SMTP_ENCRYPTION_KEY de .env (con respaldo a APP_KEK_V1).
   */
  encryptSmtpSecret(plaintext: string): { encrypted: string; keyVersion: number } {
    const keySource = this.smtpKek ? 'SMTP_ENCRYPTION_KEY' : 'APP_KEK';
    const envelope = this.encryptEnvelope(plaintext, this.activeKeyVersion, keySource);
    return {
      encrypted: Buffer.from(JSON.stringify(envelope), 'utf8').toString('base64'),
      keyVersion: this.activeKeyVersion,
    };
  }

  decryptSmtpSecret(compactToken: string): string {
    return this.decryptCompact(compactToken);
  }
}
