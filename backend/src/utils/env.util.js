function normalizeEnvValue(raw) {
    return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

function isProductionEnv(env = process.env) {
    return (
        normalizeEnvValue(env?.APP_ENV) === 'production' ||
        normalizeEnvValue(env?.NODE_ENV) === 'production'
    );
}

function isDevelopmentEnv(env = process.env) {
    return !isProductionEnv(env) && normalizeEnvValue(env?.APP_ENV) === 'dev';
}

module.exports = {
    normalizeEnvValue,
    isProductionEnv,
    isDevelopmentEnv,
};
