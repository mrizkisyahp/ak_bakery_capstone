const fs = require('node:fs');
const path = require('node:path');
const { OPENAPI_BASE } = require('./components');

const PATH_MODULES = [
    require('./paths/systemAuthUsers'),
    require('./paths/catalogMedia'),
    require('./paths/channelsEventsStock'),
    require('./paths/salesFinanceReports'),
    require('./paths/aiFeedbackDs'),
];

function buildOpenApiSpec() {
    const mergedPaths = {};

    for (const modulePaths of PATH_MODULES) {
        for (const [routePath, methods] of Object.entries(modulePaths)) {
            if (!mergedPaths[routePath]) {
                mergedPaths[routePath] = {};
            }
            for (const [method, operation] of Object.entries(methods)) {
                if (mergedPaths[routePath][method]) {
                    throw new Error(`Duplicate OpenAPI operation defined for ${method.toUpperCase()} ${routePath}`);
                }
                mergedPaths[routePath][method] = operation;
            }
        }
    }

    return {
        ...OPENAPI_BASE,
        paths: mergedPaths,
    };
}

function toOpenApiPath(expressPath) {
    return expressPath.replace(/:([A-Za-z0-9_]+)/g, '{$1}');
}

function collectExpressRoutes({
    backendRoot = path.resolve(__dirname, '..', '..'),
} = {}) {
    const appPath = path.join(backendRoot, 'src', 'app.js');
    const routeDir = path.join(backendRoot, 'src', 'routes');
    const appSrc = fs.readFileSync(appPath, 'utf8');

    const mounts = [];
    const mountRegex = /app\.use\(\s*['"]([^'"]+)['"]\s*,\s*(create\w+Router)\(/g;
    let m;
    while ((m = mountRegex.exec(appSrc)) !== null) {
        mounts.push({ prefix: m[1], factory: m[2] });
    }

    const factoryToSrc = {};
    let mediaRoutesSrc = '';
    for (const file of fs.readdirSync(routeDir)) {
        if (!file.endsWith('.js')) continue;
        const src = fs.readFileSync(path.join(routeDir, file), 'utf8');
        if (file === 'media.routes.js') {
            mediaRoutesSrc = src;
        }
        const fnRe = /function\s+(create\w+Router)/g;
        let fm;
        while ((fm = fnRe.exec(src)) !== null) {
            factoryToSrc[fm[1]] = src;
        }
    }

    const routes = [{ method: 'get', path: '/' }];

    for (const mt of mounts) {
        const src = factoryToSrc[mt.factory];
        if (!src) {
            throw new Error(`Route factory ${mt.factory} tidak ditemukan di src/routes/.`);
        }
        const startIdx = src.indexOf(`function ${mt.factory}`);
        let body = startIdx >= 0 ? src.slice(startIdx) : src;
        const nextFnIdx = body.indexOf('\nfunction create', 10);
        if (nextFnIdx > 0) {
            body = body.slice(0, nextFnIdx);
        }

        const routeRe = /router\.(get|post|put|patch|delete)\(\s*['"]([^'"]+)['"]/g;
        let rm;
        while ((rm = routeRe.exec(body)) !== null) {
            const rawFull = (mt.prefix + (rm[2] === '/' ? '' : rm[2])).replace(/\/+/g, '/');
            routes.push({
                method: rm[1].toLowerCase(),
                path: toOpenApiPath(rawFull),
            });
        }

        if (/mountMediaRoutes\(/.test(body)) {
            const mediaRe = /router\.(get|post|patch|delete)\(\s*['"]([^'"]+)['"]/g;
            let mm;
            while ((mm = mediaRe.exec(mediaRoutesSrc)) !== null) {
                const rawFull = (mt.prefix + mm[2]).replace(/\/+/g, '/');
                routes.push({
                    method: mm[1].toLowerCase(),
                    path: toOpenApiPath(rawFull),
                });
            }
        }
    }

    return routes;
}

function countMountedExpressRoutes(appInstance) {
    function walk(stack) {
        let count = 0;
        for (const layer of stack || []) {
            if (layer.route && layer.route.methods) {
                count += Object.keys(layer.route.methods).filter((m) => m !== '_all').length;
            } else if (layer.handle && Array.isArray(layer.handle.stack)) {
                count += walk(layer.handle.stack);
            }
        }
        return count;
    }
    return walk(appInstance?.router?.stack || []);
}

module.exports = {
    buildOpenApiSpec,
    collectExpressRoutes,
    countMountedExpressRoutes,
};
