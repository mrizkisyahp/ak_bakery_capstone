const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { loadFeedbackConfig } = require('../../src/config/feedback.config');
const {
    createPublicFeedbackRateLimiter,
    createPublicFeedbackLinkReadRateLimiter,
} = require('../../src/middlewares/rateLimit.middleware');
const {
    createFeedbackLinkSchema,
    revokeFeedbackLinkSchema,
    listFeedbackLinksQuerySchema,
    submitPublicFeedbackSchema,
    listPublicFeedbacksQuerySchema,
    listAdminFeedbacksQuerySchema,
    moderateFeedbackSchema,
    deleteFeedbackQuerySchema,
} = require('../../src/validators/feedback.validator');
const {
    ALLOWED_WEBSITE_SETTING_KEYS,
    validateWebsiteSettingKey,
    validateWebsiteSettingPayload,
} = require('../../src/validators/websiteSetting.validator');

describe('Slice 18 Validators & Config: feedback, website_settings, feedbackConfig', () => {
    it('loadFeedbackConfig menggunakan default aman dan memvalidasi batas integer', () => {
        const defaults = loadFeedbackConfig({});
        assert.deepEqual(defaults, {
            submitRateLimitWindowMs: 900000,
            submitRateLimitMax: 5,
            submitRateLimitIpMax: 15,
            readRateLimitWindowMs: 60000,
            readRateLimitMax: 60,
            readRateLimitIpMax: 120,
        });

        assert.throws(
            () => loadFeedbackConfig({ FEEDBACK_RATE_LIMIT_MAX: 'abc' }),
            /FEEDBACK_RATE_LIMIT_MAX/
        );
        assert.throws(
            () => loadFeedbackConfig({ FEEDBACK_READ_RATE_LIMIT_IP_MAX: '99999' }),
            /FEEDBACK_READ_RATE_LIMIT_IP_MAX/
        );
    });

    it('feedback.validator menerima payload valid & menolak field ilegal/kombinasi QR vs umum', () => {
        const validLink = createFeedbackLinkSchema.validate({
            period_id: '11111111-1111-4111-8111-111111111111',
        });
        assert.equal(validLink.error, undefined);

        const emptyRevoke = revokeFeedbackLinkSchema.validate(undefined);
        assert.equal(emptyRevoke.error, undefined);
        assert.deepEqual(emptyRevoke.value, {});

        const qrSubmit = submitPublicFeedbackSchema.validate({
            public_code: 'AbCdEf1234567890_xyz-987654',
            customer_name: '  Sari  ',
            organization: '  PT Maju Bersama  ',
            rating: 5,
            review: 'Rotinya lembut!',
        });
        assert.equal(qrSubmit.error, undefined);
        assert.equal(qrSubmit.value.customer_name, 'Sari');
        assert.equal(qrSubmit.value.organization, 'PT Maju Bersama');
        assert.equal(qrSubmit.value.source_text, null);

        const generalValid = submitPublicFeedbackSchema.validate({
            customer_name: 'Budi',
            organization: '   ',
            rating: 4,
            review: 'Enak sekali',
            source_text: 'Instagram',
        });
        assert.equal(generalValid.error, undefined);
        assert.equal(generalValid.value.organization, null);

        const orgTooLong = submitPublicFeedbackSchema.validate({
            customer_name: 'Budi',
            organization: 'A'.repeat(121),
            rating: 4,
            review: 'Enak sekali',
            source_text: 'Instagram',
        });
        assert.ok(orgTooLong.error);

        const qrWithCustomSource = submitPublicFeedbackSchema.validate({
            public_code: 'AbCdEf1234567890_xyz-987654',
            customer_name: 'Sari',
            rating: 5,
            review: 'Bagus',
            source_text: 'Instagram',
        });
        assert.ok(qrWithCustomSource.error);

        const generalWithoutSource = submitPublicFeedbackSchema.validate({
            customer_name: 'Budi',
            rating: 4,
            review: 'Enak sekali',
        });
        assert.ok(generalWithoutSource.error);

        const generalOmittedOrg = submitPublicFeedbackSchema.validate({
            customer_name: 'Budi',
            rating: 4,
            review: 'Enak sekali',
            source_text: 'Instagram',
        });
        assert.equal(generalOmittedOrg.error, undefined);
        assert.equal(generalOmittedOrg.value.organization, null);

        const serverFieldInjection = submitPublicFeedbackSchema.validate({
            customer_name: 'Budi',
            rating: 4,
            review: 'Enak',
            source_text: 'Teman',
            publication_status: 'PUBLISHED',
        });
        assert.ok(serverFieldInjection.error);

        const nonStrictRating = submitPublicFeedbackSchema.validate({
            customer_name: 'Budi',
            rating: '5',
            review: 'Enak',
            source_text: 'Teman',
        });
        assert.ok(nonStrictRating.error);

        const modValid = moderateFeedbackSchema.validate({
            version: 1,
            publication_status: 'PUBLISHED',
        });
        assert.equal(modValid.error, undefined);

        const modPending = moderateFeedbackSchema.validate({
            version: 1,
            publication_status: 'PENDING',
        });
        assert.ok(modPending.error);

        const modEditReview = moderateFeedbackSchema.validate({
            version: 1,
            publication_status: 'PUBLISHED',
            review: 'Diubah',
        });
        assert.ok(modEditReview.error);

        const delQuery = deleteFeedbackQuerySchema.validate({ version: '2' });
        assert.equal(delQuery.error, undefined);
        assert.equal(delQuery.value.version, 2);

        const delMissing = deleteFeedbackQuerySchema.validate({});
        assert.ok(delMissing.error);

        const listLinks = listFeedbackLinksQuerySchema.validate({});
        assert.equal(listLinks.error, undefined);
        const listPub = listPublicFeedbacksQuerySchema.validate({});
        assert.equal(listPub.error, undefined);
        const listAdmin = listAdminFeedbacksQuerySchema.validate({});
        assert.equal(listAdmin.error, undefined);
        assert.equal(listAdmin.value.include_deleted, 'false');
    });

    it('websiteSetting.validator memvalidasi whitelist 6 key publik & menolak secret/unknown/XSS URL', () => {
        assert.deepEqual(ALLOWED_WEBSITE_SETTING_KEYS, [
            'brand_profile',
            'whatsapp_order',
            'contact_info',
            'social_links',
            'announcement_banner',
            'hero_slides',
        ]);

        assert.throws(() => validateWebsiteSettingKey('smtp_secret'), { statusCode: 400 });
        assert.throws(() => validateWebsiteSettingKey(' brand_profile'), { statusCode: 400 });

        const brand = validateWebsiteSettingPayload('brand_profile', {
            value: {
                brand_name: 'Adis Kirani Bakery',
                logo_url: 'https://cdn.example.com/logo.webp',
            },
        });
        assert.equal(brand.value.brand_name, 'Adis Kirani Bakery');
        assert.equal(brand.value.tagline, null);

        const wa = validateWebsiteSettingPayload('whatsapp_order', {
            version: 2,
            value: {
                whatsapp_number: '6281234567890',
                display_phone: '0812-3456-7890',
                default_message_template: 'Halo AK Bakery, saya ingin pesan:',
                is_enabled: true,
            },
        });
        assert.equal(wa.version, 2);
        assert.equal(wa.value.whatsapp_number, '6281234567890');

        const contact = validateWebsiteSettingPayload('contact_info', {
            value: {
                address: 'Jl. H. Terin No. 43A',
                city: 'Depok',
                google_maps_url: 'https://maps.google.com/?q=akbakery',
                public_email: 'Halo@AdisKirani.id',
                opening_hours: [{ day: 'Senin - Minggu', hours: '08:00 - 20:00' }],
            },
        });
        assert.equal(contact.value.public_email, 'halo@adiskirani.id');

        const social = validateWebsiteSettingPayload('social_links', {
            value: {
                instagram_url: 'https://instagram.com/adiskiranibakery',
            },
        });
        assert.equal(social.value.tiktok_url, null);

        const banner = validateWebsiteSettingPayload('announcement_banner', {
            value: {
                is_active: true,
                text: 'Pre-order lebaran dibuka!',
                cta_label: 'Lihat Katalog',
                cta_url: '/katalog',
            },
        });
        assert.equal(banner.value.cta_url, '/katalog');

        assert.throws(() =>
            validateWebsiteSettingPayload('announcement_banner', {
                value: { is_active: true, text: null },
            })
        );
        assert.throws(() =>
            validateWebsiteSettingPayload('announcement_banner', {
                value: { is_active: false, cta_url: 'javascript:alert(1)' },
            })
        );
        assert.throws(() =>
            validateWebsiteSettingPayload('announcement_banner', {
                value: { is_active: false, cta_url: '//evil.example/phish' },
            })
        );
        assert.throws(() =>
            validateWebsiteSettingPayload('brand_profile', {
                value: {
                    brand_name: 'AK',
                    logo_url: 'https://user:pass@example.com/logo.png',
                },
            })
        );
        assert.throws(() =>
            validateWebsiteSettingPayload('whatsapp_order', {
                value: {
                    whatsapp_number: '6281234567890',
                    default_message_template: 'Halo',
                    is_enabled: true,
                    api_secret: 'leaked',
                },
            })
        );

        const emptyHeroSlides = validateWebsiteSettingPayload('hero_slides', {
            value: { slides: [] },
        });
        assert.deepEqual(emptyHeroSlides.value.slides, []);

        const heroSlides = validateWebsiteSettingPayload('hero_slides', {
            value: {
                slides: [
                    {
                        id: 'poster-1',
                        title: '  Promo Snack Box  ',
                        image_url: 'https://cdn.example.com/hero-1.webp',
                        alt: 'Promo Snack Box AK Bakery',
                        sort_order: 2,
                        is_published: false,
                    },
                    {
                        id: 'poster_2',
                        image_url: 'http://localhost:3000/images/hero-2.webp',
                        alt: 'Promo Roti Manis',
                    },
                ],
            },
        });
        assert.equal(heroSlides.value.slides.length, 2);
        assert.equal(heroSlides.value.slides[0].id, 'poster-1');
        assert.equal(heroSlides.value.slides[0].title, 'Promo Snack Box');
        assert.equal(heroSlides.value.slides[0].sort_order, 2);
        assert.equal(heroSlides.value.slides[0].is_published, false);
        assert.equal(heroSlides.value.slides[1].title, null);
        assert.equal(heroSlides.value.slides[1].is_published, true);

        // Invalid hero_slides: duplicate id, >10 slides, javascript: URL, credentials in URL, unknown prop, bad sort_order/is_published
        assert.throws(() =>
            validateWebsiteSettingPayload('hero_slides', {
                value: {
                    slides: [
                        { id: 'dup', image_url: 'https://cdn.example.com/1.webp', alt: 'A' },
                        { id: 'dup', image_url: 'https://cdn.example.com/2.webp', alt: 'B' },
                    ],
                },
            })
        );
        assert.throws(() =>
            validateWebsiteSettingPayload('hero_slides', {
                value: {
                    slides: Array.from({ length: 11 }, (_, idx) => ({
                        id: `slide-${idx}`,
                        image_url: `https://cdn.example.com/${idx}.webp`,
                        alt: `Slide ${idx}`,
                    })),
                },
            })
        );
        assert.throws(() =>
            validateWebsiteSettingPayload('hero_slides', {
                value: {
                    slides: [{ id: 'bad-url', image_url: 'javascript:alert(1)', alt: 'XSS' }],
                },
            })
        );
        assert.throws(() =>
            validateWebsiteSettingPayload('hero_slides', {
                value: {
                    slides: [
                        {
                            id: 'bad-cred',
                            image_url: 'https://user:pass@example.com/1.webp',
                            alt: 'Cred',
                        },
                    ],
                },
            })
        );
        assert.throws(() =>
            validateWebsiteSettingPayload('hero_slides', {
                value: {
                    slides: [
                        {
                            id: 'extra-prop',
                            image_url: 'https://cdn.example.com/1.webp',
                            alt: 'Extra',
                            updated_at: '2026-12-14T00:00:00.000Z',
                        },
                    ],
                },
            })
        );
        assert.throws(() =>
            validateWebsiteSettingPayload('hero_slides', {
                value: {
                    slides: [
                        {
                            id: 'bad-order',
                            image_url: 'https://cdn.example.com/1.webp',
                            alt: 'Bad Order',
                            sort_order: 0,
                        },
                    ],
                },
            })
        );
        assert.throws(() =>
            validateWebsiteSettingPayload('hero_slides', {
                value: {
                    slides: [
                        {
                            id: 'bad-pub',
                            image_url: 'https://cdn.example.com/1.webp',
                            alt: 'Bad Pub',
                            is_published: 'true',
                        },
                    ],
                },
            })
        );
    });

    it('createPublicFeedbackRateLimiter & createPublicFeedbackLinkReadRateLimiter memisahkan bucket per IP untuk public_code sama', () => {
        function invokeLimiter(limiter, { ip, body = {}, params = {} }) {
            const headers = {};
            let nextErr = null;
            limiter(
                { ip, body, params },
                { set: (k, v) => { headers[k.toLowerCase()] = v; } },
                (err) => { nextErr = err || null; }
            );
            return { nextErr, headers };
        }

        const submitLimiter = createPublicFeedbackRateLimiter({
            windowMs: 60000,
            maxPerKey: 2,
            maxPerIp: 4,
            onBlocked: () => {},
        });
        const qrCode = 'SharedQrCode_1234567890123456';

        assert.equal(invokeLimiter(submitLimiter, { ip: '203.0.113.10', body: { public_code: qrCode } }).nextErr, null);
        assert.equal(invokeLimiter(submitLimiter, { ip: '203.0.113.10', body: { public_code: qrCode } }).nextErr, null);
        const blockedIpA = invokeLimiter(submitLimiter, { ip: '203.0.113.10', body: { public_code: qrCode } });
        assert.equal(blockedIpA.nextErr?.statusCode, 429);
        assert.ok(Number(blockedIpA.headers['retry-after']) >= 1);

        // IP berbeda pada public_code event yang sama tetap dilayani (anti global Event-QR DoS)
        assert.equal(invokeLimiter(submitLimiter, { ip: '203.0.113.11', body: { public_code: qrCode } }).nextErr, null);
        assert.equal(invokeLimiter(submitLimiter, { ip: '203.0.113.11', body: { public_code: qrCode } }).nextErr, null);

        // Link read limiter juga memisahkan per-IP + code dan tetap enforce maxPerIp lintas code
        const linkReadLimiter = createPublicFeedbackLinkReadRateLimiter({
            windowMs: 60000,
            maxPerKey: 2,
            maxPerIp: 3,
            onBlocked: () => {},
        });
        assert.equal(invokeLimiter(linkReadLimiter, { ip: '198.51.100.5', params: { code: 'code_A' } }).nextErr, null);
        assert.equal(invokeLimiter(linkReadLimiter, { ip: '198.51.100.5', params: { code: 'code_B' } }).nextErr, null);
        assert.equal(invokeLimiter(linkReadLimiter, { ip: '198.51.100.5', params: { code: 'code_C' } }).nextErr, null);
        assert.equal(invokeLimiter(linkReadLimiter, { ip: '198.51.100.5', params: { code: 'code_D' } }).nextErr?.statusCode, 429);
        assert.equal(invokeLimiter(linkReadLimiter, { ip: '198.51.100.6', params: { code: 'code_A' } }).nextErr, null);
    });
});
