const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
    createCreateServiceCredentialSchema,
    revokeServiceCredentialSchema,
    listServiceCredentialsQuerySchema,
    emptyQuerySchema,
} = require('../../src/validators/serviceCredential.validator');

describe('Service Credential Validator Unit Tests', () => {
    describe('createCreateServiceCredentialSchema', () => {
        it('accepts valid payload with default scope and expires_in_days', () => {
            const schema = createCreateServiceCredentialSchema(365);
            const { error, value } = schema.validate({
                label: '  DS Pipeline Colab  ',
                expires_in_days: 30,
            });
            assert.equal(error, undefined);
            assert.equal(value.label, 'DS Pipeline Colab');
            assert.equal(value.scope, 'DS_READ');
            assert.equal(value.expires_in_days, 30);
        });

        it('accepts explicit ISO 8601 expires_at with timezone', () => {
            const schema = createCreateServiceCredentialSchema(365);
            const { error, value } = schema.validate({
                label: 'Notebook Batch',
                expires_at: '2027-01-15T12:00:00+07:00',
            });
            assert.equal(error, undefined);
            assert.equal(value.expires_at, '2027-01-15T12:00:00+07:00');
        });

        it('rejects empty label, control characters, and NUL byte', () => {
            const schema = createCreateServiceCredentialSchema(365);
            for (const label of ['', '   ', 'abc\ndef', 'abc\rdef', 'abc\u0000def']) {
                const { error } = schema.validate({ label });
                assert.ok(error, `Expected error for label ${JSON.stringify(label)}`);
            }
        });

        it('rejects unsupported scopes and unknown fields', () => {
            const schema = createCreateServiceCredentialSchema(365);
            assert.ok(schema.validate({ label: 'Test', scope: 'ADMIN' }).error);
            assert.ok(schema.validate({ label: 'Test', extra: true }).error);
        });

        it('rejects expires_at without timezone and both expires_in_days and expires_at together', () => {
            const schema = createCreateServiceCredentialSchema(365);
            assert.ok(
                schema.validate({
                    label: 'No TZ',
                    expires_at: '2027-01-15T12:00:00',
                }).error
            );
            assert.ok(
                schema.validate({
                    label: 'Both',
                    expires_in_days: 10,
                    expires_at: '2027-01-15T12:00:00Z',
                }).error
            );
        });

        it('enforces configurable maxTtlDays on expires_in_days', () => {
            const schema = createCreateServiceCredentialSchema(90);
            assert.equal(schema.validate({ label: 'Valid', expires_in_days: 90 }).error, undefined);
            assert.ok(schema.validate({ label: 'TooLong', expires_in_days: 91 }).error);
        });
    });

    describe('revokeServiceCredentialSchema & queries', () => {
        it('accepts optional reason or null and rejects NUL or unknown keys', () => {
            assert.equal(revokeServiceCredentialSchema.validate({}).error, undefined);
            assert.equal(revokeServiceCredentialSchema.validate({ reason: null }).error, undefined);
            assert.equal(
                revokeServiceCredentialSchema.validate({ reason: 'Rotasi bulanan' }).error,
                undefined
            );
            assert.ok(revokeServiceCredentialSchema.validate({ reason: 'bad\u0000' }).error);
            assert.ok(revokeServiceCredentialSchema.validate({ force: true }).error);
        });

        it('validates listServiceCredentialsQuerySchema and emptyQuerySchema', () => {
            const { error, value } = listServiceCredentialsQuerySchema.validate({
                status: 'active',
                sort_by: 'last_used_at',
                sort_order: 'ASC',
            });
            assert.equal(error, undefined);
            assert.equal(value.status, 'ACTIVE');
            assert.equal(value.sort_by, 'last_used_at');
            assert.equal(value.sort_order, 'asc');
            assert.equal(value.page, 1);
            assert.equal(value.limit, 20);

            assert.ok(listServiceCredentialsQuerySchema.validate({ status: 'UNKNOWN' }).error);
            assert.ok(emptyQuerySchema.validate({ page: 1 }).error);
        });
    });
});
