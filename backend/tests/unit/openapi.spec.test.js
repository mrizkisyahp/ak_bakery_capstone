const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildOpenApiSpec, collectExpressRoutes } = require('../../src/openapi');

const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete']);

function resolveJsonPointer(root, ref) {
    if (typeof ref !== 'string' || !ref.startsWith('#/')) {
        return { valid: false, reason: `Non-local ref: ${ref}` };
    }
    const parts = ref
        .slice(2)
        .split('/')
        .map((p) => p.replace(/~1/g, '/').replace(/~0/g, '~'));
    let cursor = root;
    for (const part of parts) {
        if (!cursor || typeof cursor !== 'object' || !(part in cursor)) {
            return { valid: false, reason: `Missing pointer target: ${ref}` };
        }
        cursor = cursor[part];
    }
    return { valid: true, target: cursor };
}

function collectRefs(node, acc = []) {
    if (!node || typeof node !== 'object') return acc;
    if (Array.isArray(node)) {
        for (const item of node) collectRefs(item, acc);
        return acc;
    }
    if (typeof node.$ref === 'string') {
        acc.push(node.$ref);
    }
    for (const val of Object.values(node)) {
        collectRefs(val, acc);
    }
    return acc;
}

describe('OpenAPI 3.0.3 Specification Unit Tests', () => {
    const spec = buildOpenApiSpec();

    it('memiliki struktur dasar OpenAPI 3.0.3, info, servers, tags, dan securitySchemes yang valid', () => {
        assert.equal(spec.openapi, '3.0.3');
        assert.ok(spec.info && spec.info.title && spec.info.version);
        assert.ok(Array.isArray(spec.servers) && spec.servers.length >= 1);
        assert.ok(Array.isArray(spec.tags) && spec.tags.length >= 10);

        const schemeKeys = Object.keys(spec.components?.securitySchemes || {});
        for (const reqScheme of [
            'cookieAuth',
            'chatCookieAuth',
            'serviceBearerAuth',
            'serviceTokenHeader',
            'cronSecretAuth',
        ]) {
            assert.ok(schemeKeys.includes(reqScheme), `Missing securityScheme ${reqScheme}`);
        }
    });

    it('memiliki paritas 100% dua arah terhadap seluruh route Express yang terpasang', () => {
        const expressRoutes = collectExpressRoutes();
        const expressSet = new Set(
            expressRoutes.map((r) => `${r.method.toUpperCase()} ${r.path}`)
        );

        const specSet = new Set();
        for (const [routePath, pathItem] of Object.entries(spec.paths || {})) {
            for (const method of Object.keys(pathItem)) {
                if (HTTP_METHODS.has(method)) {
                    specSet.add(`${method.toUpperCase()} ${routePath}`);
                }
            }
        }

        const missingInSpec = [...expressSet].filter((r) => !specSet.has(r));
        const extraInSpec = [...specSet].filter((r) => !expressSet.has(r));

        assert.deepEqual(missingInSpec, [], `Route Express belum terdokumentasi: ${missingInSpec.join(', ')}`);
        assert.deepEqual(extraInSpec, [], `Route OpenAPI tidak ditemukan di Express: ${extraInSpec.join(', ')}`);
        assert.equal(specSet.size, expressSet.size);
    });

    it('seluruh $ref valid, operationId unik, path param dideklarasikan, dan security scheme terdaftar', () => {
        const refs = collectRefs(spec);
        for (const ref of refs) {
            const check = resolveJsonPointer(spec, ref);
            assert.ok(check.valid, check.reason);
        }

        const knownSecuritySchemes = new Set(Object.keys(spec.components.securitySchemes));
        const seenOperationIds = new Set();

        for (const [routePath, pathItem] of Object.entries(spec.paths)) {
            const pathLevelParams = new Map();
            for (const p of pathItem.parameters || []) {
                const resolved = p.$ref ? resolveJsonPointer(spec, p.$ref).target : p;
                if (resolved?.in === 'path') {
                    pathLevelParams.set(resolved.name, resolved);
                }
            }

            const pathPlaceholders = [...routePath.matchAll(/\{([A-Za-z0-9_]+)\}/g)].map((m) => m[1]);

            for (const [method, operation] of Object.entries(pathItem)) {
                if (!HTTP_METHODS.has(method)) continue;

                assert.ok(operation.operationId, `${method} ${routePath} wajib punya operationId`);
                assert.ok(
                    !seenOperationIds.has(operation.operationId),
                    `Duplicate operationId: ${operation.operationId}`
                );
                seenOperationIds.add(operation.operationId);

                assert.ok(Array.isArray(operation.tags) && operation.tags.length >= 1);
                assert.ok(operation.summary && operation.summary.length > 0);

                const responseCodes = Object.keys(operation.responses || {});
                assert.ok(
                    responseCodes.some((c) => /^2\d\d$/.test(c)),
                    `${operation.operationId} wajib punya respons 2xx`
                );

                // Validate path parameters declared
                const opPathParams = new Map(pathLevelParams);
                for (const p of operation.parameters || []) {
                    const resolved = p.$ref ? resolveJsonPointer(spec, p.$ref).target : p;
                    if (resolved?.in === 'path') {
                        opPathParams.set(resolved.name, resolved);
                    }
                }
                for (const placeholder of pathPlaceholders) {
                    const decl = opPathParams.get(placeholder);
                    assert.ok(decl, `${operation.operationId} kurang path parameter {${placeholder}}`);
                    assert.equal(decl.required, true, `{${placeholder}} di ${operation.operationId} wajib required: true`);
                }

                // Validate security schemes referenced
                for (const secObj of operation.security || []) {
                    for (const schemeName of Object.keys(secObj)) {
                        assert.ok(
                            knownSecuritySchemes.has(schemeName),
                            `Unknown securityScheme ${schemeName} di ${operation.operationId}`
                        );
                    }
                }
            }
        }
    });

    it('tidak ada enum string berisi null [M-1] dan skema kontrak kunci sesuai implementasi [H-1][H-2]', () => {
        function walkSchemas(node, pointer = '#') {
            if (!node || typeof node !== 'object') return;
            if (Array.isArray(node)) {
                node.forEach((item, idx) => walkSchemas(item, `${pointer}/${idx}`));
                return;
            }
            if (node.type === 'string' && Array.isArray(node.enum)) {
                assert.equal(
                    node.enum.includes(null),
                    false,
                    `OpenAPI enum string tidak boleh mengandung null di ${pointer}`
                );
            }
            for (const [k, v] of Object.entries(node)) {
                walkSchemas(v, `${pointer}/${k}`);
            }
        }
        walkSchemas(spec);

        // [H-1] Spot checks
        const manualSaleProps =
            spec.paths['/api/v1/sales'].post.requestBody.content['application/json'].schema
                .properties.items.items.properties;
        assert.ok(manualSaleProps.components);
        assert.equal(manualSaleProps.override_components, undefined);

        const chatPost = spec.paths['/api/v1/public/chat/messages'].post;
        assert.ok(chatPost.parameters.some((p) => p.name === 'Idempotency-Key' && p.in === 'header'));
        assert.ok(
            chatPost.responses[201].content['application/json'].schema.properties.data.properties
                .request
        );

        const fbPostSchema =
            spec.paths['/api/v1/public/feedbacks'].post.requestBody.content['application/json']
                .schema;
        assert.ok(Array.isArray(fbPostSchema.oneOf) && fbPostSchema.oneOf.length === 2);

        // [H-2] Spot checks
        const resetDataSchema =
            spec.paths['/api/v1/auth/reset-password'].post.responses[200].content[
                'application/json'
            ].schema.properties.data;
        assert.equal(resetDataSchema.nullable, true);

        const svcCreateDataProps =
            spec.paths['/api/v1/service-credentials'].post.responses[201].content[
                'application/json'
            ].schema.properties.data.properties;
        assert.ok(svcCreateDataProps.service_credential && svcCreateDataProps.token);
    });

    it('AUD-M04: batas Joi validator & struktur DTO OpenAPI sinkron pada seluruh 9 titik kontrak', () => {
        const { createFaqSchema, updateFaqSchema } = require('../../src/validators/faq.validator');
        const { submitPublicFeedbackSchema } = require('../../src/validators/feedback.validator');
        const { updateSaleSchema, voidSaleSchema } = require('../../src/validators/sale.validator');
        const { updateSelfProfileSchema } = require('../../src/validators/user.validator');
        const { resetPasswordSchema } = require('../../src/validators/auth.validator');
        const { revokeServiceCredentialSchema } = require('../../src/validators/serviceCredential.validator');

        const ruleVal = (joiFieldDesc, ruleName) =>
            joiFieldDesc?.rules?.find((r) => r.name === ruleName)?.args?.limit;

        // 1. public/website-settings -> array
        const pubWsSchema =
            spec.paths['/api/v1/public/website-settings'].get.responses[200].content['application/json']
                .schema.properties.data.properties.settings;
        assert.equal(pubWsSchema.type, 'array');

        // 2. FAQs POST/PATCH -> no top-level sync_job & matching Joi lengths (question 1..1000, answer 1..4000)
        const faqPostOp = spec.paths['/api/v1/faqs'].post;
        const faqPatchOp = spec.paths['/api/v1/faqs/{id}'].patch;
        assert.equal(
            faqPostOp.responses[201].content['application/json'].schema.properties.data.properties.sync_job,
            undefined
        );
        assert.equal(
            faqPatchOp.responses[200].content['application/json'].schema.properties.data.properties.sync_job,
            undefined
        );
        const faqJoiCreate = createFaqSchema.describe().keys;
        const faqJoiUpdate = updateFaqSchema.describe().keys;
        for (const faqProps of [
            faqPostOp.requestBody.content['application/json'].schema.properties,
            faqPatchOp.requestBody.content['application/json'].schema.properties,
        ]) {
            assert.equal(faqProps.question.minLength, ruleVal(faqJoiCreate.question, 'min'));
            assert.equal(faqProps.question.maxLength, ruleVal(faqJoiCreate.question, 'max'));
            assert.equal(faqProps.answer.minLength, ruleVal(faqJoiCreate.answer, 'min'));
            assert.equal(faqProps.answer.maxLength, ruleVal(faqJoiCreate.answer, 'max'));
        }
        assert.equal(ruleVal(faqJoiUpdate.answer, 'max'), 4000);

        // 3. POST /public/feedbacks -> 410 response, PublicFeedbackRecord (tanpa version), bounds Joi sinkron
        const fbPostOp = spec.paths['/api/v1/public/feedbacks'].post;
        assert.ok(fbPostOp.responses[410]);
        assert.equal(
            fbPostOp.responses[201].content['application/json'].schema.properties.data.properties.feedback.$ref,
            '#/components/schemas/PublicFeedbackRecord'
        );
        assert.equal(spec.components.schemas.PublicFeedbackRecord.properties.version, undefined);
        const fbJoi = submitPublicFeedbackSchema.describe().keys;
        const [fbQrVariant, fbGenVariant] = fbPostOp.requestBody.content['application/json'].schema.oneOf;
        assert.equal(fbQrVariant.properties.public_code.maxLength, 128);
        assert.equal(fbQrVariant.properties.review.minLength, ruleVal(fbJoi.review, 'min'));
        assert.equal(fbGenVariant.properties.review.minLength, ruleVal(fbJoi.review, 'min'));
        assert.equal(fbGenVariant.properties.source_text.maxLength, 150);
        assert.equal(
            submitPublicFeedbackSchema.validate({
                customer_name: 'Dina',
                rating: 5,
                review: 'Bagus',
                source_text: 'a'.repeat(150),
            }).error,
            undefined
        );
        assert.ok(
            submitPublicFeedbackSchema.validate({
                customer_name: 'Dina',
                rating: 5,
                review: 'Bagus',
                source_text: 'a'.repeat(151),
            }).error
        );

        // 4. MediaImage -> bebas public_id, menyertakan product_id/snackbox_id
        const mediaImgProps = spec.components.schemas.MediaImage.properties;
        assert.equal(mediaImgProps.public_id, undefined);
        assert.ok(mediaImgProps.product_id && mediaImgProps.snackbox_id);

        // 5 & 6. sales PATCH reason (500) & POST /void void_reason (500)
        const patchSaleReason =
            spec.paths['/api/v1/sales/{id}'].patch.requestBody.content['application/json'].schema.properties.reason;
        const voidSaleReason =
            spec.paths['/api/v1/sales/{id}/void'].post.requestBody.content['application/json'].schema.properties.void_reason;
        assert.equal(patchSaleReason.maxLength, ruleVal(updateSaleSchema.describe().keys.reason, 'max'));
        assert.equal(voidSaleReason.maxLength, ruleVal(voidSaleSchema.describe().keys.void_reason, 'max'));

        // 7. PATCH /users/me full_name 1..150
        const meName =
            spec.paths['/api/v1/users/me'].patch.requestBody.content['application/json'].schema.properties.full_name;
        const meJoiName = updateSelfProfileSchema.describe().keys.full_name;
        assert.equal(meName.minLength, ruleVal(meJoiName, 'min'));
        assert.equal(meName.maxLength, ruleVal(meJoiName, 'max'));

        // 8. POST /auth/reset-password token 1..256
        const resetTok =
            spec.paths['/api/v1/auth/reset-password'].post.requestBody.content['application/json'].schema.properties.token;
        const resetJoiTok = resetPasswordSchema.describe().keys.token;
        assert.equal(resetTok.minLength, ruleVal(resetJoiTok, 'min'));
        assert.equal(resetTok.maxLength, ruleVal(resetJoiTok, 'max'));

        // 9. POST /service-credentials/{id}/revoke reason nullable: true
        const revokeReason =
            spec.paths['/api/v1/service-credentials/{id}/revoke'].post.requestBody.content['application/json'].schema.properties.reason;
        const revokeJoiReason = revokeServiceCredentialSchema.describe().keys.reason;
        assert.equal(revokeReason.nullable, revokeJoiReason.allow.includes(null));
        assert.equal(revokeReason.maxLength, ruleVal(revokeJoiReason, 'max'));

        // 10. Product.product_code & per-status Error responses example parity
        const prodSchemaProps = spec.components.schemas.Product.properties;
        const postProdProps = spec.paths['/api/v1/products'].post.requestBody.content['application/json'].schema.properties;
        const patchProdProps = spec.paths['/api/v1/products/{id}'].patch.requestBody.content['application/json'].schema.properties;
        assert.equal(prodSchemaProps.product_code.nullable, true);
        assert.equal(prodSchemaProps.product_code.maxLength, 32);
        assert.equal(postProdProps.product_code.nullable, true);
        assert.equal(patchProdProps.product_code.nullable, true);
        assert.notEqual(
            spec.components.responses.UnauthorizedError.content['application/json'].example.message,
            spec.components.responses.ValidationError.content['application/json'].example.message
        );
    });

    it('backend/openapi.json sinkron dengan buildOpenApiSpec() dan bebas teks rahasia/internal', () => {
        const diskPath = path.resolve(__dirname, '..', '..', 'openapi.json');
        const diskContent = fs.readFileSync(diskPath, 'utf8');
        const expected = `${JSON.stringify(spec, null, 2)}\n`;
        assert.equal(diskContent, expected);

        const forbiddenPatterns = [
            /AGENTS\.md/i,
            /trap_log/i,
            /\.env\.test\.local/i,
            /ak_bakery_test_user/i,
        ];
        for (const pattern of forbiddenPatterns) {
            assert.equal(pattern.test(diskContent), false, `openapi.json tidak boleh menyebut ${pattern}`);
        }
    });
});
