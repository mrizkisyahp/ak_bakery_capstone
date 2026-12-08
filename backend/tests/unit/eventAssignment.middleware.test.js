const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createEventAssignmentMiddleware } = require('../../src/middlewares/eventAssignment.middleware');

describe('eventAssignment.middleware', () => {
    it('mengembalikan 401 jika req.auth kosong', async () => {
        const mw = createEventAssignmentMiddleware({
            eventAssignmentService: { getActiveAssignmentForSpg: async () => null },
        }).requireActiveEventAssignment();

        let nextErr;
        await mw({}, {}, (err) => {
            nextErr = err;
        });
        assert.equal(nextErr.statusCode, 401);
    });

    it('menolak 403 untuk role bukan SPG atau SPG tanpa penugasan aktif', async () => {
        const mw = createEventAssignmentMiddleware({
            eventAssignmentService: { getActiveAssignmentForSpg: async () => null },
        }).requireActiveEventAssignment();

        let adminErr;
        await mw({ auth: { user: { id: 'u1', role: 'ADMIN' } } }, {}, (err) => {
            adminErr = err;
        });
        assert.equal(adminErr.statusCode, 403);

        let spgErr;
        await mw({ auth: { user: { id: 'u2', role: 'SPG' } } }, {}, (err) => {
            spgErr = err;
        });
        assert.equal(spgErr.statusCode, 403);
    });

    it('mendukung allowSuperadminBypass untuk SUPERADMIN dan menyematkan req.activeAssignment untuk SPG aktif', async () => {
        const activeObj = { id: 'assign-1', period_id: 'period-1' };
        let serviceCalled = 0;
        const mw = createEventAssignmentMiddleware({
            eventAssignmentService: {
                getActiveAssignmentForSpg: async () => {
                    serviceCalled += 1;
                    return activeObj;
                },
            },
        }).requireActiveEventAssignment({ allowSuperadminBypass: true });

        const ownerReq = { auth: { user: { id: 'u0', role: 'SUPERADMIN' } } };
        let ownerErr;
        await mw(ownerReq, {}, (err) => {
            ownerErr = err;
        });
        assert.equal(ownerErr, undefined);
        assert.equal(ownerReq.activeAssignment, null);
        assert.equal(serviceCalled, 0);

        const spgReq = { auth: { user: { id: 'u2', role: 'SPG' } } };
        let spgErr;
        await mw(spgReq, {}, (err) => {
            spgErr = err;
        });
        assert.equal(spgErr, undefined);
        assert.deepEqual(spgReq.activeAssignment, activeObj);
        assert.equal(serviceCalled, 1);
    });
});