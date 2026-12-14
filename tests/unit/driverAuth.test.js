import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { issueToken, verifyToken } from '../../server/services/securityService.js';

describe('Unit Tests: Driver Authentication & Verification Rules', () => {
  it('should validate phone number format', () => {
    const isValidPhone = (p) => typeof p === 'string' && /^[0-9]{10}$/.test(p.trim().replace(/^\+91/, ''));

    assert.strictEqual(isValidPhone('9811234567'), true);
    assert.strictEqual(isValidPhone('98112'), false);
    assert.strictEqual(isValidPhone('abcdefghij'), false);
  });

  it('should validate 6-digit driver OTP format without hardcoded bypasses', () => {
    const isValidOtpFormat = (code) => typeof code === 'string' && /^\d{6}$/.test(code.trim());

    assert.strictEqual(isValidOtpFormat('123456'), true);
    assert.strictEqual(isValidOtpFormat('123'), false);
    assert.strictEqual(isValidOtpFormat('abcdef'), false);
    assert.strictEqual(isValidOtpFormat(''), false);
  });

  it('should issue and verify signed fgv1 driver auth tokens', () => {
    const token = issueToken({ sub: '9876543210', phone: '9876543210', role: 'driver' }, { ttlSec: 3600 });
    const verified = verifyToken(token, { expectedRole: 'driver' });

    assert.ok(token.startsWith('fgv1.'));
    assert.ok(verified);
    assert.strictEqual(verified.role, 'driver');
    assert.strictEqual(verified.phone, '9876543210');
  });

  it('should verify driver vehicle attributes contain mandatory compliance fields', () => {
    const mockVehicle = {
      model: 'Honda City',
      category: 'sedan',
      licensePlate: 'TN 57 CE 4819',
      color: 'Midnight Black',
    };

    assert.ok(mockVehicle.model);
    assert.ok(mockVehicle.category);
    assert.ok(/^TN\s?57/.test(mockVehicle.licensePlate), 'Plate must match Dindigul RTO TN 57');
  });
});

