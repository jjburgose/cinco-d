import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';

export interface CompactEnvelopePayload {
  ciphertext: string;
  iv: string;
  authTag: string;
  encryptedDek: string;
  keyVersion: number;
}

function getKekBuffer(keyVersion = 1): Buffer {
  const hex = process.env[`APP_KEK_V${keyVersion}`];
  if (!hex || !/^[0-9a-fA-F]{64}$/.test(hex)) {
    throw new Error(`APP_KEK_V${keyVersion} no está definida o no tiene 64 caracteres hexadecimales.`);
  }
  return Buffer.from(hex, 'hex');
}

export function encryptCompactSecret(plaintext: string, keyVersion = 1): string {
  const kek = getKekBuffer(keyVersion);
  const dek = randomBytes(32);

  const dataIv = randomBytes(12);
  const dataCipher = createCipheriv('aes-256-gcm', dek, dataIv);
  const ciphertext = Buffer.concat([dataCipher.update(plaintext, 'utf8'), dataCipher.final()]);
  const authTag = dataCipher.getAuthTag();

  const dekIv = randomBytes(12);
  const dekCipher = createCipheriv('aes-256-gcm', kek, dekIv);
  const wrappedDek = Buffer.concat([dekCipher.update(dek), dekCipher.final()]);
  const dekAuthTag = dekCipher.getAuthTag();

  const payload: CompactEnvelopePayload = {
    ciphertext: ciphertext.toString('base64'),
    iv: dataIv.toString('base64'),
    authTag: authTag.toString('base64'),
    encryptedDek: Buffer.concat([dekIv, dekAuthTag, wrappedDek]).toString('base64'),
    keyVersion,
  };

  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
}

export function decryptCompactSecret(compactToken: string): string {
  const payload = JSON.parse(
    Buffer.from(compactToken, 'base64').toString('utf8'),
  ) as CompactEnvelopePayload;

  const kek = getKekBuffer(payload.keyVersion);
  const packedDek = Buffer.from(payload.encryptedDek, 'base64');
  const dekIv = packedDek.subarray(0, 12);
  const dekAuthTag = packedDek.subarray(12, 28);
  const wrappedDek = packedDek.subarray(28);

  const dekDecipher = createDecipheriv('aes-256-gcm', kek, dekIv);
  dekDecipher.setAuthTag(dekAuthTag);
  const dek = Buffer.concat([dekDecipher.update(wrappedDek), dekDecipher.final()]);

  const dataDecipher = createDecipheriv('aes-256-gcm', dek, Buffer.from(payload.iv, 'base64'));
  dataDecipher.setAuthTag(Buffer.from(payload.authTag, 'base64'));
  const plaintext = Buffer.concat([
    dataDecipher.update(Buffer.from(payload.ciphertext, 'base64')),
    dataDecipher.final(),
  ]);

  return plaintext.toString('utf8');
}
