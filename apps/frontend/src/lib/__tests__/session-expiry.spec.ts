import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeJwtExpMs,
  getProtectedRouteScope,
  isSessionExpiring,
  resetSessionExpiryState,
  shouldTriggerSessionExpiryForPath,
  subscribeSessionExpired,
  triggerSessionExpired,
  type SessionExpiredEvent,
} from '../session-expiry';

function makeFakeJwt(payload: Record<string, unknown>): string {
  const encode = (obj: Record<string, unknown>) =>
    Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}.signature`;
}

describe('session-expiry helper', () => {
  it('decodifica correctamente el claim exp de un JWT en milisegundos', () => {
    const token = makeFakeJwt({ sub: 'u1', exp: 1800000000 });
    assert.equal(decodeJwtExpMs(token), 1800000000 * 1000);
    assert.equal(decodeJwtExpMs('invalid.token'), null);
    assert.equal(decodeJwtExpMs(null), null);
  });

  it('excluye rutas públicas y de login/OTP/refresh del disparo automático de expiración', () => {
    assert.equal(shouldTriggerSessionExpiryForPath('/api/auth/login'), false);
    assert.equal(shouldTriggerSessionExpiryForPath('/api/auth/email/verify-code'), false);
    assert.equal(shouldTriggerSessionExpiryForPath('/api/auth/refresh'), false);
    assert.equal(shouldTriggerSessionExpiryForPath('/api/superadmin/auth/login'), false);
    assert.equal(shouldTriggerSessionExpiryForPath('/api/public/bootstrap'), false);

    assert.equal(shouldTriggerSessionExpiryForPath('/api/auth/me'), true);
    assert.equal(shouldTriggerSessionExpiryForPath('/api/auth/me/password'), true);
    assert.equal(shouldTriggerSessionExpiryForPath('/api/grading/gradebook?periodId=1'), true);
    assert.equal(shouldTriggerSessionExpiryForPath('/api/superadmin/tenants'), true);
  });

  it('identifica correctamente las rutas protegidas por alcance', () => {
    assert.equal(getProtectedRouteScope('/admin'), 'TENANT');
    assert.equal(getProtectedRouteScope('/docente'), 'TENANT');
    assert.equal(getProtectedRouteScope('/familia'), 'TENANT');
    assert.equal(getProtectedRouteScope('/superadmin'), 'SUPER_ADMIN');
    assert.equal(getProtectedRouteScope('/login'), null);
    assert.equal(getProtectedRouteScope('/'), null);
  });

  it('deduplica disparos simultáneos y permite rearmar tras resetSessionExpiryState', () => {
    resetSessionExpiryState();
    const events: SessionExpiredEvent[] = [];
    const unsubscribe = subscribeSessionExpired((e) => events.push(e));

    try {
      assert.equal(isSessionExpiring(), false);
      assert.equal(triggerSessionExpired('TENANT', 'Token expirado'), true);
      assert.equal(isSessionExpiring(), true);
      // Segundo disparo paralelo debe ser ignorado
      assert.equal(triggerSessionExpired('TENANT', 'Segundo error 401'), false);
      assert.equal(events.length, 1);
      assert.equal(events[0]?.scope, 'TENANT');
      assert.equal(events[0]?.message, 'Token expirado');

      resetSessionExpiryState();
      assert.equal(isSessionExpiring(), false);
      assert.equal(triggerSessionExpired('SUPER_ADMIN'), true);
      assert.equal(events.length, 2);
      assert.equal(events[1]?.scope, 'SUPER_ADMIN');
    } finally {
      unsubscribe();
      resetSessionExpiryState();
    }
  });
});
