const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
    CHANNEL_KINDS,
    createSalesChannelSchema,
    updateSalesChannelSchema,
    listSalesChannelsQuerySchema,
    createConsignmentPartnerSchema,
    updateConsignmentPartnerSchema,
    listConsignmentPartnersQuerySchema,
    createConsignmentBranchSchema,
    updateConsignmentBranchSchema,
    listConsignmentBranchesQuerySchema,
} = require('../../src/validators/channel.validator');

const VALID_UUID = '00000000-0000-4000-8000-000000000010';

describe('channel.validator', () => {
    it('createSalesChannelSchema memvalidasi channel_kind, trim name, strict is_active, dan menolak field asing', () => {
        for (const kind of CHANNEL_KINDS) {
            const { error, value } = createSalesChannelSchema.validate({
                name: '  Booth Mall  ',
                channel_kind: kind,
            });
            assert.equal(error, undefined);
            assert.equal(value.name, 'Booth Mall');
            assert.equal(value.channel_kind, kind);
            assert.equal(value.is_active, true);
        }

        const invalidKind = createSalesChannelSchema.validate({
            name: 'Kanal',
            channel_kind: 'MARKETPLACE',
        });
        assert.ok(invalidKind.error);

        const blankName = createSalesChannelSchema.validate({
            name: '   ',
            channel_kind: 'EVENT',
        });
        assert.ok(blankName.error);

        const nulByte = createSalesChannelSchema.validate({
            name: 'Kanal\u0000A',
            channel_kind: 'EVENT',
        });
        assert.ok(nulByte.error);

        const strictBool = createSalesChannelSchema.validate({
            name: 'Kanal',
            channel_kind: 'ONLINE',
            is_active: 'true',
        });
        assert.ok(strictBool.error);

        const extraField = createSalesChannelSchema.validate({
            name: 'Kanal',
            channel_kind: 'DIRECT',
            extra: 1,
        });
        assert.ok(extraField.error);
    });

    it('updateSalesChannelSchema mewajibkan version integer >= 1 dan minimal 1 field perubahan', () => {
        const emptyPatch = updateSalesChannelSchema.validate({ version: 1 });
        assert.ok(emptyPatch.error);

        const floatVersion = updateSalesChannelSchema.validate({
            name: 'Baru',
            version: 1.5,
        });
        assert.ok(floatVersion.error);

        const stringVersion = updateSalesChannelSchema.validate({
            name: 'Baru',
            version: '1',
        });
        assert.ok(stringVersion.error);

        const valid = updateSalesChannelSchema.validate({
            channel_kind: 'ONLINE',
            is_active: false,
            version: 2,
        });
        assert.equal(valid.error, undefined);
        assert.equal(valid.value.channel_kind, 'ONLINE');
        assert.equal(valid.value.is_active, false);
        assert.equal(valid.value.version, 2);
    });

    it('listSalesChannelsQuerySchema menerapkan default pagination, filter enum, dan whitelist sort', () => {
        const { error, value } = listSalesChannelsQuerySchema.validate({});
        assert.equal(error, undefined);
        assert.equal(value.page, 1);
        assert.equal(value.limit, 20);
        assert.equal(value.sort_by, 'name');
        assert.equal(value.sort_order, 'asc');

        const validFilter = listSalesChannelsQuerySchema.validate({
            channel_kind: 'CONSIGNMENT',
            is_active: 'false',
            sort_by: 'channel_kind',
            sort_order: 'DESC',
        });
        assert.equal(validFilter.error, undefined);
        assert.equal(validFilter.value.sort_order, 'desc');

        const invalidSort = listSalesChannelsQuerySchema.validate({ sort_by: 'id' });
        assert.ok(invalidSort.error);
    });

    it('partner schemas memvalidasi create, update, dan list query', () => {
        const created = createConsignmentPartnerSchema.validate({ name: '  Toko Oleh-Oleh  ' });
        assert.equal(created.error, undefined);
        assert.equal(created.value.name, 'Toko Oleh-Oleh');
        assert.equal(created.value.is_active, true);

        const emptyPatch = updateConsignmentPartnerSchema.validate({ version: 1 });
        assert.ok(emptyPatch.error);

        const validPatch = updateConsignmentPartnerSchema.validate({
            is_active: false,
            version: 1,
        });
        assert.equal(validPatch.error, undefined);

        const queryRes = listConsignmentPartnersQuerySchema.validate({
            is_active: 'true',
            search: 'Toko',
            sort_by: 'updated_at',
        });
        assert.equal(queryRes.error, undefined);
    });

    it('branch schemas menormalisasi address spasi/null ke null, menolak NUL byte/non-string, dan memvalidasi UUID partner_id', () => {
        const created = createConsignmentBranchSchema.validate({
            partner_id: VALID_UUID,
            name: '  Cabang Margonda  ',
            address: '   ',
        });
        assert.equal(created.error, undefined);
        assert.equal(created.value.address, null);

        const nonStringAddr = createConsignmentBranchSchema.validate({
            partner_id: VALID_UUID,
            name: 'Cabang A',
            address: 123,
        });
        assert.ok(nonStringAddr.error);

        const nulAddr = createConsignmentBranchSchema.validate({
            partner_id: VALID_UUID,
            name: 'Cabang A',
            address: 'Jl. Merdeka\u00001',
        });
        assert.ok(nulAddr.error);

        const clearAddr = updateConsignmentBranchSchema.validate({
            address: null,
            version: 1,
        });
        assert.equal(clearAddr.error, undefined);
        assert.equal(clearAddr.value.address, null);

        const blankClearAddr = updateConsignmentBranchSchema.validate({
            address: '  ',
            version: 1,
        });
        assert.equal(blankClearAddr.error, undefined);
        assert.equal(blankClearAddr.value.address, null);

        const emptyBranchPatch = updateConsignmentBranchSchema.validate({ version: 1 });
        assert.ok(emptyBranchPatch.error);

        const cityCreated = createConsignmentBranchSchema.validate({
            partner_id: VALID_UUID,
            name: 'Cabang Transmart',
            city: '  Depok  ',
            branch_code: '  TM-01  ',
        });
        assert.equal(cityCreated.error, undefined);
        assert.equal(cityCreated.value.city, 'Depok');
        assert.equal(cityCreated.value.branch_code, 'TM-01');

        const blankCityCode = createConsignmentBranchSchema.validate({
            partner_id: VALID_UUID,
            name: 'Cabang Null',
            city: '   ',
            branch_code: null,
        });
        assert.equal(blankCityCode.error, undefined);
        assert.equal(blankCityCode.value.city, null);
        assert.equal(blankCityCode.value.branch_code, null);

        assert.ok(
            createConsignmentBranchSchema.validate({
                partner_id: VALID_UUID,
                name: 'Cabang',
                city: 123,
            }).error
        );
        assert.ok(
            createConsignmentBranchSchema.validate({
                partner_id: VALID_UUID,
                name: 'Cabang',
                city: 'Depok\u00001',
            }).error
        );
        assert.ok(
            createConsignmentBranchSchema.validate({
                partner_id: VALID_UUID,
                name: 'Cabang',
                city: 'x'.repeat(101),
            }).error
        );
        assert.ok(
            createConsignmentBranchSchema.validate({
                partner_id: VALID_UUID,
                name: 'Cabang',
                branch_code: 456,
            }).error
        );
        assert.ok(
            createConsignmentBranchSchema.validate({
                partner_id: VALID_UUID,
                name: 'Cabang',
                branch_code: 'TM\u000001',
            }).error
        );
        assert.ok(
            createConsignmentBranchSchema.validate({
                partner_id: VALID_UUID,
                name: 'Cabang',
                branch_code: 'x'.repeat(51),
            }).error
        );

        const patchOnlyCity = updateConsignmentBranchSchema.validate({
            city: '  Bogor  ',
            version: 1,
        });
        assert.equal(patchOnlyCity.error, undefined);
        assert.equal(patchOnlyCity.value.city, 'Bogor');

        const patchOnlyBranchCode = updateConsignmentBranchSchema.validate({
            branch_code: '  TM-02  ',
            version: 1,
        });
        assert.equal(patchOnlyBranchCode.error, undefined);
        assert.equal(patchOnlyBranchCode.value.branch_code, 'TM-02');

        const clearCityCode = updateConsignmentBranchSchema.validate({
            city: null,
            branch_code: '   ',
            version: 2,
        });
        assert.equal(clearCityCode.error, undefined);
        assert.equal(clearCityCode.value.city, null);
        assert.equal(clearCityCode.value.branch_code, null);

        const badPartnerUuid = listConsignmentBranchesQuerySchema.validate({
            partner_id: 'bukan-uuid',
        });
        assert.ok(badPartnerUuid.error);
    });
});