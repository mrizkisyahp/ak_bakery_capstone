/* eslint-disable no-console */
const fs = require('node:fs');
const path = require('node:path');
const { buildOpenApiSpec } = require('../src/openapi');

function main() {
    const spec = buildOpenApiSpec();
    const outPath = path.resolve(__dirname, '..', 'openapi.json');
    const serialized = `${JSON.stringify(spec, null, 2)}\n`;
    fs.writeFileSync(outPath, serialized, 'utf8');

    const pathCount = Object.keys(spec.paths).length;
    const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete']);
    let opCount = 0;
    for (const methods of Object.values(spec.paths)) {
        opCount += Object.keys(methods).filter((k) => HTTP_METHODS.has(k)).length;
    }

    console.log(`Generated ${path.relative(process.cwd(), outPath)} (${pathCount} paths, ${opCount} operations).`);
}

main();
