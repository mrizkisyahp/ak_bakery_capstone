const AppError = require('../utils/appError');

function createEventAssignmentMiddleware({ eventAssignmentService }) {
    function requireActiveEventAssignment({ allowSuperadminBypass = false } = {}) {
        return async function checkActiveEventAssignment(req, res, next) {
            try {
                if (!req.auth || !req.auth.user || !req.auth.user.id) {
                    return next(new AppError('Autentikasi diperlukan.', 401));
                }

                if (allowSuperadminBypass && req.auth.user.role === 'SUPERADMIN') {
                    req.activeAssignment = null;
                    return next();
                }

                if (req.auth.user.role !== 'SPG') {
                    return next(
                        new AppError('Anda tidak memiliki izin untuk mengakses resource ini.', 403)
                    );
                }

                const activeAssignment = await eventAssignmentService.getActiveAssignmentForSpg(
                    req.auth.user.id
                );

                if (!activeAssignment) {
                    return next(
                        new AppError('Anda tidak memiliki penugasan event aktif saat ini.', 403)
                    );
                }

                req.activeAssignment = activeAssignment;
                return next();
            } catch (error) {
                return next(error);
            }
        };
    }

    return {
        requireActiveEventAssignment,
    };
}

module.exports = { createEventAssignmentMiddleware };